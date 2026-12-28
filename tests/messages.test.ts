import { asc, eq } from 'drizzle-orm'
import webhooks from 'twilio/lib/webhooks/webhooks.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { appointments, appointmentTypeLeaders, appointmentTypes, heGroupMembers, heGroups, leaderHours, leaders, members, textMessages, textOptOuts, textThreads } from '../server/schema.ts'
import { remindersFor, optOutIn, whyNotSent } from '../shared/texting.ts'
import { addDays, sayWhen, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { addAccount, call, json, leader, resetDatabase, signIn } from './helpers.ts'

const SITE = 'https://ward.example'
const TOKEN = 'test-auth-token'
const SAM = '+18015550100'
const DAY = addDays(wardToday(), 7)
const at = (clock: string, day = DAY) => wardInstant(day, clock)

type Sent = { sid: string; status: string; form: Record<string, string> }

/** Stands in for Twilio: remembers what it was sent, and can be told to misbehave. */
const twilio = {
  sent: [] as Sent[],
  /** Answers the next requests to send a text. */
  next: [] as (() => Response | Promise<Response>)[],
  refuseCancel: false,
  reset() {
    this.sent = []
    this.next = []
    this.refuseCancel = false
  },
  live: () => twilio.sent.filter((s) => s.status === 'scheduled').map((s) => s.form.SendAt),
  now: () => twilio.sent.filter((s) => !s.form.SendAt),
}
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status })

async function fakeFetch(url: string, init: RequestInit) {
  const path = url.split('/Accounts/AC1/')[1]
  if (!path) throw new Error(`Unexpected request to ${url}`)
  const form = Object.fromEntries(new URLSearchParams(String(init.body ?? '')))
  if (path === 'Messages.json') {
    const special = twilio.next.shift()
    if (special) return special()
    const text = { sid: `SM${twilio.sent.length + 1}`, status: form.SendAt ? 'scheduled' : 'accepted', form }
    twilio.sent.push(text)
    return answer({ sid: text.sid, status: text.status }, 201)
  }
  const text = twilio.sent.find((s) => path === `Messages/${s.sid}.json`)
  if (!text) return answer({ code: 20404 }, 404)
  if (init.method === 'POST') {
    if (twilio.refuseCancel) return answer({ code: 20500 }, 500)
    if (text.status !== 'scheduled') return answer({ code: 30409 }, 400)
    text.status = 'canceled'
  }
  return answer({ sid: text.sid, status: text.status, error_code: null })
}

beforeEach(async () => {
  await resetDatabase()
  twilio.reset()
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  for (const [name, value] of Object.entries({
    VERCEL_ENV: 'production',
    APP_URL: SITE,
    TWILIO_ACCOUNT_SID: 'AC1',
    TWILIO_AUTH_TOKEN: TOKEN,
    TWILIO_MESSAGING_SERVICE_SID: 'MG1',
    CRON_SECRET: 'a-long-enough-secret',
  })) {
    vi.stubEnv(name, value)
  }
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** A request signed the way Twilio signs them. */
function hook(path: string, fields: Record<string, string>, { signature, host = SITE }: { signature?: string; host?: string } = {}) {
  const params: Record<string, string> = { AccountSid: 'AC1', ...fields }
  return app.request(host + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Twilio-Signature': signature ?? webhooks.getExpectedTwilioSignature(TOKEN, SITE + path, params),
    },
    body: new URLSearchParams(params).toString(),
  })
}
let incoming = 0
const textIn = (Body: string, extra: Record<string, string> = {}) =>
  hook('/api/twilio/inbound', { MessageSid: `IN${++incoming}`, From: SAM, To: '+18015559999', Body, NumMedia: '0', ...extra })

const daily = (secret = 'a-long-enough-secret') =>
  app.request('/api/cron/daily', { headers: { Authorization: `Bearer ${secret}` } })

const texts = () => db.select().from(textMessages).orderBy(asc(textMessages.id))
const outgoing = async () => (await texts()).filter((t) => t.direction === 'out')

/** A bishop with hours a week from today, and a function that books with him. */
async function bookable() {
  const [bishop] = await db.insert(leaders).values({ wardId: 1, name: 'Bishop Lee', calling: 'Bishop', takesAppointments: true, breakMinutes: 0 }).returning()
  const [type] = await db.insert(appointmentTypes).values({ wardId: 1, slug: 'x', name: 'Temple recommend', minutes: 30 }).returning()
  await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: type.id, leaderId: bishop.id })
  await db.insert(leaderHours).values({ wardId: 1, leaderId: bishop.id, weekday: weekday(DAY), starts: '13:00', ends: '18:00' })
  const book = (clock: string, extra: object = {}) =>
    json('POST /api/appointments/book', {
      body: { typeId: type.id, startsAt: at(clock), name: 'Sam', phone: '801-555-0100', notes: 'Private note', textsOk: true, ...extra },
    })
  return { bishop, type, book }
}
const hoursBefore = (instant: Date, hours: number) =>
  new Date(instant.getTime() - hours * 60 * 60 * 1000).toISOString().replace('.000', '')

describe('booking with texts', () => {
  it('sends a confirmation and hands both reminders to Twilio', async () => {
    const { book } = await bookable()
    const { manageToken, texted } = await book('13:00')
    expect(texted).toBe(true)
    const [confirmation, day, hour] = twilio.sent.map((s) => s.form)
    expect(twilio.sent).toHaveLength(3)
    const when = sayWhen(at('13:00'))
    expect(confirmation).toMatchObject({ To: SAM, MessagingServiceSid: 'MG1', StatusCallback: `${SITE}/api/twilio/status?text=2` })
    expect(confirmation.Body).toBe(
      `Bishopric: You're set with Bishop Lee, ${when}, Somewhere. Change it: ${SITE}/${FIRST_WARD}/appt/change#${manageToken}` +
        `\n\nPlease save this number as Test Ward, and don't text private details. Reply STOP to opt out.`,
    )
    expect(day).toMatchObject({ ScheduleType: 'fixed', SendAt: hoursBefore(at('13:00'), 24) })
    expect(hour).toMatchObject({ SendAt: hoursBefore(at('13:00'), 1), Body: 'Bishopric: Reminder: your appointment with Bishop Lee is at 1:00 PM.' })
    for (const { Body } of [confirmation, day, hour]) {
      expect(Body).not.toMatch(/Temple|Private note/)
      // One unusual character more than doubles what a text costs.
      expect(Body).toMatch(/^[\x20-\x7e\n]*$/)
    }
    expect((await outgoing()).map((t) => t.status)).toEqual(['queued', 'scheduled', 'scheduled'])
  })

  it('texts nobody who didn’t check the box', async () => {
    const { book } = await bookable()
    expect((await book('13:00', { textsOk: undefined })).texted).toBe(false)
    expect((await book('14:00', { textsOk: false })).texted).toBe(false)
    expect(twilio.sent).toEqual([])
    expect(await texts()).toEqual([])
  })

  it('needs a number it can text when the box is checked', async () => {
    const { type } = await bookable()
    const body = { typeId: type.id, startsAt: at('13:00'), name: 'Sam', phone: '555-0100', textsOk: true }
    expect((await call('POST', '/api/appointments/book', { body })).status).toBe(400)
    expect((await call('POST', '/api/appointments/book', { body: { ...body, textsOk: false } })).status).toBe(200)
  })

  it('still books when Twilio is down or refuses, and says no text went', async () => {
    const { book } = await bookable()
    const down = () => Promise.reject(new Error('offline'))
    twilio.next = [down, down, down]
    expect((await book('13:00')).texted).toBe(false)
    expect((await outgoing()).map((t) => t.status)).toEqual(['unknown', 'unknown', 'unknown'])

    twilio.next = [() => answer({ code: 21614 }, 400), () => answer({ code: 21614 }, 400), () => answer({ code: 21614 }, 400)]
    expect((await book('14:00', { phone: '801-555-0111' })).texted).toBe(false)
    expect((await outgoing()).slice(3).map((t) => [t.status, t.errorCode])).toEqual(Array(3).fill(['failed', 21614]))
    expect(await db.select().from(appointments)).toHaveLength(2)
  })

  it('replaces the reminders when the appointment moves, and cancels them when it’s cancelled', async () => {
    const { book } = await bookable()
    const { manageToken } = await book('13:00')
    const link = `/api/appointments/manage/${manageToken}`
    expect((await call('PUT', link, { body: { startsAt: at('15:00') } })).status).toBe(200)
    expect(twilio.live()).toEqual([hoursBefore(at('15:00'), 24), hoursBefore(at('15:00'), 1)])
    expect(twilio.now().at(-1)!.form.Body).toContain(`Your appointment is now ${sayWhen(at('15:00'))} with Bishop Lee`)

    // Back to the first time: reminders cancelled earlier don't block new ones.
    expect((await call('PUT', link, { body: { startsAt: at('13:00') } })).status).toBe(200)
    expect(twilio.live()).toEqual([hoursBefore(at('13:00'), 24), hoursBefore(at('13:00'), 1)])

    expect((await call('DELETE', link)).status).toBe(200)
    expect(twilio.live()).toEqual([])
    expect(twilio.now().at(-1)!.form.Body).toBe(`Bishopric: Your appointment on ${sayWhen(at('13:00'))} is cancelled. Book again: ${SITE}/${FIRST_WARD}/appt`)
  })

  it('stops texting a number that has had too many, without failing the booking', async () => {
    const { book } = await bookable()
    const { manageToken } = await book('13:00')
    for (let i = 0; i < 12; i++) {
      const res = await call('PUT', `/api/appointments/manage/${manageToken}`, { body: { startsAt: at(i % 2 ? '13:00' : '14:00') } })
      expect(res.status).toBe(200)
    }
    expect(twilio.now()).toHaveLength(10)
    // The reminders still follow the appointment.
    expect(twilio.live()).toEqual([hoursBefore(at('13:00'), 24), hoursBefore(at('13:00'), 1)])
  })
})

describe('leaders booking, moving and cancelling', () => {
  it('texts only when they choose to, and always fixes the reminders', async () => {
    const { bishop, type } = await bookable()
    const { cookie } = await leader('secretary')
    const body = { typeId: type.id, leaderId: bishop.id, startsAt: at('13:00'), name: 'Sam', phone: '801-555-0100' }
    await json('POST /api/portal/appointments', { cookie, body: { ...body, textsOk: true } })
    expect(twilio.now()).toHaveLength(1)

    const move = { leaderId: bishop.id, startsAt: at('16:00'), notify: false }
    expect((await call('PUT', '/api/portal/appointments/1', { cookie, body: move })).status).toBe(200)
    expect(twilio.now()).toHaveLength(1)
    expect(twilio.live()).toEqual([hoursBefore(at('16:00'), 24), hoursBefore(at('16:00'), 1)])

    expect((await call('DELETE', '/api/portal/appointments/1?notify=no', { cookie })).status).toBe(200)
    expect(twilio.now()).toHaveLength(1)
    expect(twilio.live()).toEqual([])

    await json('POST /api/portal/appointments', { cookie, body })
    expect(twilio.sent.filter((s) => s.status !== 'canceled')).toHaveLength(1)
  })

  it('shows a reminder Twilio won’t cancel, until the daily job stops it', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('secretary')
    await book('13:00')
    twilio.refuseCancel = true
    await call('DELETE', '/api/portal/appointments/1?notify=no', { cookie })
    // Cancelled appointments leave the list, so check with one that moved.
    await book('14:00', { phone: '801-555-0111' })
    await call('PUT', '/api/portal/appointments/2', { cookie, body: { leaderId: 1, startsAt: at('15:00') } })
    const stuck = async () =>
      (await json('GET /api/portal/appointments', { cookie })).bookings.find((b) => b.id === 2)!.reminderStuck
    expect(await stuck()).toBe(true)
    twilio.refuseCancel = false
    expect((await daily()).status).toBe(200)
    expect(await stuck()).toBe(false)
    expect(twilio.live()).toEqual([hoursBefore(at('15:00'), 24), hoursBefore(at('15:00'), 1)])
  })

  it('cancels a reminder that was still being created when the appointment was cancelled', async () => {
    const { book } = await bookable()
    twilio.next = [
      () => answer({ sid: 'SMfirst', status: 'accepted' }, 201),
      async () => {
        await db.update(appointments).set({ status: 'cancelled' })
        await db.update(textMessages).set({ status: 'cancelling' }).where(eq(textMessages.reminder, 'day'))
        twilio.sent.push({ sid: 'SMlate', status: 'scheduled', form: { SendAt: 'x' } })
        return answer({ sid: 'SMlate', status: 'scheduled' }, 201)
      },
    ]
    await book('13:00')
    expect(twilio.live()).toEqual([])
    expect((await outgoing()).map((t) => t.status)).toEqual(['queued', 'cancelled'])
  })
})

describe('texts from people', () => {
  it('are refused unless Twilio signed them for this address', async () => {
    const fields = { MessageSid: 'IN-x', From: SAM, Body: 'Hi' }
    const path = '/api/twilio/inbound'
    const signed = (url: string, params: Record<string, string>, token = TOKEN) =>
      webhooks.getExpectedTwilioSignature(token, url, params)
    const all = { AccountSid: 'AC1', ...fields }
    const bad = {
      none: '',
      nonsense: 'abc',
      'another token': signed(SITE + path, all, 'other'),
      'another address': signed(`https://evil.example${path}`, all),
      'other contents': signed(SITE + path, { ...all, Body: 'Bye' }),
    }
    for (const [why, signature] of Object.entries(bad)) {
      expect((await hook(path, fields, { signature })).status, why).toBe(403)
    }
    // Asking for the site by another name doesn't change which address is checked.
    const spoofed = signed(`https://evil.example${path}`, all)
    expect((await hook(path, fields, { signature: spoofed, host: 'https://evil.example' })).status).toBe(403)
    expect((await hook(path, { ...fields, AccountSid: 'AC2' })).status).toBe(403)
    expect((await hook('/api/twilio/status?text=1', { MessageSid: 'SM1', MessageStatus: 'delivered' }, { signature: 'abc' })).status).toBe(403)
    expect(await texts()).toEqual([])

    vi.stubEnv('TWILIO_AUTH_TOKEN', '')
    expect((await textIn('Hi')).status).toBe(503)
  })

  it('are saved once, however often Twilio sends them, and get no automatic answer', async () => {
    await db.insert(members).values({ wardId: 1, name: 'Sam', phone: '801-555-0100', mobile: SAM })
    const res = await textIn('Can I come at 2?\0', { MessageSid: 'IN-same' })
    expect([res.status, res.headers.get('content-type'), await res.text()]).toEqual([
      200,
      'text/xml',
      '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
    ])
    await Promise.all([1, 2].map(() => textIn('Can I come at 2?', { MessageSid: 'IN-same' })))
    await textIn('', { NumMedia: '2' })
    expect(await texts()).toMatchObject([
      { direction: 'in', body: 'Can I come at 2?', pictures: 0 },
      { direction: 'in', body: '', pictures: 2 },
    ])
    expect(await db.select().from(textThreads)).toMatchObject([{ mobile: SAM, memberId: 1 }])
    expect(twilio.sent).toEqual([])
  })

  describe('with pictures', () => {
    const file = (letter: string) => `ME${letter.repeat(32)}`
    const list = '/api/portal/texts/1/media'
    const open = (id: string, headers: Record<string, string>) =>
      app.request(`/api/wards/${FIRST_WARD}${list.slice(4)}/file?file=${encodeURIComponent(id)}`, { headers })

    it('get them from Twilio when a leader looks, and never pass on something that could run', async () => {
      const { cookie } = await leader('bishopric')
      await textIn('Look', { MessageSid: 'MM1', NumMedia: '3' })
      const asked: { url: string; headers: Record<string, string> }[] = []
      const files: Record<string, [string, string]> = {
        [file('a')]: ['image/jpeg', 'jpeg'],
        [file('b')]: ['video/mp4', 'mp4'],
        [file('c')]: ['image/svg+xml', '<svg onload="alert(1)"/>'],
      }
      vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string> }) => {
        asked.push({ url, headers: init.headers })
        if (url.endsWith('/Messages/MM1/Media.json')) {
          return answer({ media_list: Object.entries(files).map(([sid, [content_type]]) => ({ sid, content_type })) })
        }
        const [type, body] = files[url.split('/Messages/MM1/Media/')[1]]
        const part = init.headers.Range ? { status: 206, headers: { 'Content-Type': type, 'Content-Range': 'bytes 0-1/3' } } : { headers: { 'Content-Type': type } }
        return new Response(body, part)
      })

      expect(await (await call('GET', list, { cookie })).json()).toEqual([
        { file: file('a'), kind: 'image' },
        { file: file('b'), kind: 'video' },
        { file: file('c'), kind: 'other' },
      ])
      const picture = await open(file('a'), { Cookie: cookie })
      expect([picture.status, await picture.text()]).toEqual([200, 'jpeg'])
      expect(Object.fromEntries(picture.headers)).toMatchObject({
        'content-type': 'image/jpeg',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=3600',
      })
      const video = await open(file('b'), { Cookie: cookie, Range: 'bytes=0-1' })
      expect([video.status, video.headers.get('content-range')]).toEqual([206, 'bytes 0-1/3'])
      expect(asked.at(-1)!.headers.Range).toBe('bytes=0-1')
      expect((await open(file('c'), { Cookie: cookie })).status).toBe(404)

      // Nobody else, and nothing but a file, whatever the address says.
      const before = asked.length
      expect((await open(file('a'), {})).status).toBe(401)
      const { cookie: clerk } = await leader('activities')
      expect((await open(file('a'), { Cookie: clerk })).status).toBe(403)
      for (const id of ['', '../../Messages.json', `${file('a')}/../x`]) expect((await open(id, { Cookie: cookie })).status, id).toBe(404)
      expect(asked).toHaveLength(before)
    })

    it('say so when Twilio can’t be reached, and ask nothing about a text without any', async () => {
      const { cookie } = await leader('bishopric')
      await textIn('Look', { NumMedia: '1' })
      await textIn('Just words')
      const down = vi.fn(async () => Promise.reject(new Error('down')))
      vi.stubGlobal('fetch', down)
      expect((await call('GET', list, { cookie })).status).toBe(503)
      expect((await open(file('a'), { Cookie: cookie })).status).toBe(404)
      const before = down.mock.calls.length
      expect(await (await call('GET', '/api/portal/texts/2/media', { cookie })).json()).toEqual([])
      expect(down.mock.calls).toHaveLength(before)
    })
  })

  it('STOP ends every text to that number, even for a new member record, until START', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('bishopric')
    await book('13:00')
    expect((await textIn('stop', { OptOutType: 'STOP' })).status).toBe(200)
    expect(twilio.live()).toEqual([])
    const before = twilio.sent.length

    expect((await book('14:00')).texted).toBe(false)
    expect((await call('POST', '/api/portal/messages/1', { cookie, body: { body: 'Hi' } })).status).toBe(409)
    await daily()
    expect(twilio.sent).toHaveLength(before)
    const { bookings } = await json('GET /api/portal/appointments', { cookie })
    expect(bookings.map((b) => b.textsOk)).toEqual([false, false])

    // Deleting them and adding them again doesn't undo it.
    const member = { name: 'Sam', phone: '801-555-0100', textConsent: true }
    const { id } = await json('POST /api/portal/members', { cookie, body: member })
    await call('DELETE', `/api/portal/members/${id}`, { cookie })
    await json('POST /api/portal/members', { cookie, body: member })
    expect(await json('GET /api/portal/members', { cookie })).toMatchObject([{ name: 'Sam', optedOut: true }])

    await textIn('START', { OptOutType: 'START' })
    expect(await db.select().from(textOptOuts)).toEqual([])
    expect((await book('15:00')).texted).toBe(true)
  })

  it('knows the opt-out words if Twilio doesn’t say which was sent', () => {
    expect(['stop', ' Unsubscribe ', 'START', 'Please stop by', 'HELP'].map((t) => optOutIn(t))).toEqual(['STOP', 'STOP', 'START', null, null])
    expect(optOutIn('stop', 'HELP')).toBeNull()
  })
})

describe('delivery updates', () => {
  const update = (id: number, sid: string, MessageStatus: string, extra = {}) =>
    hook(`/api/twilio/status?text=${id}`, { MessageSid: sid, MessageStatus, ...extra })
  // Text 1 is the line about the booking, so the confirmation is 2 and the reminders are 3 and 4.
  const status = async (id: number) => (await db.select().from(textMessages).where(eq(textMessages.id, id)))[0]

  it('only move a text forward, in whatever order they arrive', async () => {
    const { book } = await bookable()
    await book('13:00')
    expect((await update(2, 'SM1', 'delivered')).status).toBe(204)
    await update(2, 'SM1', 'sent')
    await update(2, 'SM1', 'queued')
    expect((await status(2)).status).toBe('delivered')
    // An update for another text can't change this one.
    await update(3, 'SM-other', 'delivered')
    expect((await status(3)).status).toBe('scheduled')
    // Lines about appointments aren't texts, so nothing changes them.
    await update(1, 'SM-line', 'delivered')
    expect((await status(1)).status).toBe('received')
    // Without our id, Twilio's is enough.
    await hook('/api/twilio/status', { MessageSid: 'SM3', MessageStatus: 'sent' })
    expect((await status(4)).status).toBe('sent')
    expect((await update(999, 'SM999', 'sent')).status).toBe(204)
  })

  it('settle a text we never got an answer about', async () => {
    const { book } = await bookable()
    twilio.next = [() => Promise.reject(new Error('timed out'))]
    await book('13:00')
    expect((await status(2)).status).toBe('unknown')
    await update(2, 'SMlate', 'sent')
    expect(await status(2)).toMatchObject({ status: 'sent', twilioSid: 'SMlate' })
  })

  it('treat “unsubscribed” as an opt-out', async () => {
    const { book } = await bookable()
    await book('13:00')
    await update(2, 'SM1', 'undelivered', { ErrorCode: '21610' })
    expect(await status(2)).toMatchObject({ status: 'failed', errorCode: 21610 })
    expect(await db.select().from(textOptOuts)).toMatchObject([{ mobile: SAM }])
    expect(twilio.live()).toEqual([])
    expect(whyNotSent(21610)).toBe('they replied STOP.')
  })
})

describe('the inbox', () => {
  it('keeps unread separate for each leader', async () => {
    const { cookie } = await leader('secretary')
    await addAccount('bishopric')
    const other = await signIn('bishopric@example.com')
    await textIn('One')
    await textIn('Two', { From: '+18015550111' })
    const unread = async (who: string) => (await json('GET /api/portal/messages', { cookie: who })).threads.filter((t) => t.unread).map((t) => t.last.body)
    expect(await unread(cookie)).toEqual(['Two', 'One'])
    await call('POST', '/api/portal/messages/1/read', { cookie, body: { lastMessageId: 1 } })
    expect(await unread(cookie)).toEqual(['Two'])
    expect(await unread(other)).toEqual(['Two', 'One'])

    await textIn('Three')
    expect(await unread(cookie)).toEqual(['Three', 'Two'])
    // A slow request about an older text doesn't bring the dot back.
    await json('POST /api/portal/messages/read', { cookie })
    await call('POST', '/api/portal/messages/1/read', { cookie, body: { lastMessageId: 1 } })
    expect(await unread(cookie)).toEqual([])
    expect(await unread(other)).toHaveLength(2)
  })

  it('answers people who texted us, and says who we are the first time', async () => {
    const { cookie } = await leader('secretary')
    await textIn('Is the bishop free?')
    const reply = (body: string) => call('POST', '/api/portal/messages/1', { cookie, body: { body } })
    expect((await reply('Yes, at 2.')).status).toBe(200)
    expect((await reply('See you then.')).status).toBe(200)
    expect((await reply('   ')).status).toBe(400)
    expect(twilio.sent.map((s) => s.form.Body)).toEqual([
      'Bishopric: Yes, at 2.\n\nPlease save this number as Test Ward, and don\'t text private details. Reply STOP to opt out.',
      'See you then.',
    ])
    const res = await call('GET', '/api/portal/messages/1', { cookie })
    expect(await res.json()).toMatchObject({
      name: null,
      blocked: null,
      messages: [{ direction: 'in' }, { direction: 'out', authorName: 'secretary' }, { body: 'See you then.' }],
    })
  })

  it('doesn’t let leaders text someone who only agreed to appointment texts', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('secretary')
    await book('13:00')
    const thread = async () => (await (await call('GET', '/api/portal/messages/1', { cookie })).json()) as { blocked: string | null }
    const reply = () => call('POST', '/api/portal/messages/1', { cookie, body: { body: 'Hi' } })
    expect((await thread()).blocked).toBe('no_consent')
    expect((await reply()).status).toBe(409)
    // Agreeing at this number is enough. Agreeing at another one isn't.
    const { id } = await json('POST /api/portal/members', { cookie, body: { name: 'Sam', phone: '801-555-0100', textConsent: true } })
    expect(await thread()).toMatchObject({ name: 'Sam', blocked: null })
    expect((await reply()).status).toBe(200)
    await call('PUT', `/api/portal/members/${id}`, { cookie, body: { phone: '801-555-0177', textConsent: true } })
    expect((await thread()).blocked).toBe('no_consent')
  })

  it('shows appointments as lines without what they’re for', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('secretary')
    await textIn('Hi')
    await book('13:00')
    const seen = await (await call('GET', '/api/portal/messages/1', { cookie })).text()
    expect(seen).toContain(`Booked with Bishop Lee, ${sayWhen(at('13:00'))}`)
    expect(seen).not.toMatch(/Temple|Private note/)
  })

  it('links a number to a member, by hand or when exactly one member has it', async () => {
    const { cookie } = await leader('secretary')
    await textIn('Hi')
    const thread = async () => (await json('GET /api/portal/messages', { cookie })).threads[0]
    expect((await thread()).name).toBeNull()
    const add = (name: string, phone: string) => json('POST /api/portal/members', { cookie, body: { name, phone } })
    const { id } = await add('Roommate', '801-555-0111')
    const link = (memberId: number | null) => call('PUT', '/api/portal/messages/1/member', { cookie, body: { memberId } })
    expect((await link(999)).status).toBe(404)
    expect((await link(id)).status).toBe(200)
    expect((await thread()).name).toBe('Roommate')
    expect((await link(null)).status).toBe(200)
    await add('Sam', '801-555-0100')
    expect((await thread()).name).toBe('Sam')

    // Two people with one number: we can't tell who is texting.
    await add('Twin A', '801-555-0122')
    await add('Twin B', '801-555-0122')
    await textIn('Hello', { From: '+18015550122' })
    expect((await thread()).name).toBeNull()
  })

  it('shows a few details about a linked member, and an apartment only when the name is theirs alone', async () => {
    const { cookie } = await leader('secretary')
    await textIn('Hi')
    const details = async () => {
      const res = await call('GET', '/api/portal/messages/1', { cookie })
      return ((await res.json()) as { member: { apartment: string | null } | null }).member
    }
    expect(await details()).toBeNull()
    const [group] = await db.insert(heGroups).values({ wardId: 1, name: 'Group 1', semester: 'Fall 2026' }).returning()
    await db.insert(heGroupMembers).values({ wardId: 1, groupId: group.id, name: 'Sam', apartment: '12' })
    const { id: memberId } = await json('POST /api/portal/members', { cookie, body: { name: 'Sam', phone: '801-555-0100' } })
    await db.insert(leaders).values({ wardId: 1, name: 'Sam', memberId, calling: 'Teacher' })
    expect(await details()).toEqual({
      phone: '801-555-0100',
      mobile: SAM,
      email: null,
      callings: ['Teacher'],
      organization: null,
      apartment: '12',
    })
    await json('POST /api/portal/members', { cookie, body: { name: 'Sam' } })
    expect((await details())?.apartment).toBeNull()
  })

  it('deletes a member’s texts with them, after stopping their reminders', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('bishopric')
    await db.insert(members).values({ wardId: 1, name: 'Sam', phone: '801-555-0100', mobile: SAM })
    await book('13:00')
    twilio.refuseCancel = true
    expect((await call('DELETE', '/api/portal/members/1', { cookie })).status).toBe(503)
    expect(await db.select().from(members)).toHaveLength(1)
    twilio.refuseCancel = false
    expect((await call('DELETE', '/api/portal/members/1', { cookie })).status).toBe(200)
    expect(twilio.live()).toEqual([])
    expect(await texts()).toEqual([])
    await daily()
    expect(twilio.live()).toEqual([])
    expect(await db.select().from(appointments)).toMatchObject([{ name: 'Sam', status: 'booked', memberId: null }])
  })
})

describe('where texts really go', () => {
  it('only to test numbers anywhere but the real site', async () => {
    const { book } = await bookable()
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('TEXTING_TEST_NUMBERS', '801-555-0199, (801) 555-0111')
    await book('13:00')
    expect(twilio.sent).toEqual([])
    expect((await outgoing()).map((t) => t.status)).toEqual(['simulated', 'simulated', 'simulated'])
    await book('14:00', { phone: '801-555-0111' })
    expect(twilio.sent).toHaveLength(3)
  })

  it('only to test numbers on the real site while it’s being tested, and saves nothing for anyone else', async () => {
    const { bishop, type, book } = await bookable()
    const { cookie } = await leader('bishopric')
    vi.stubEnv('TEXTING_TEST_NUMBERS', '801-555-0111')
    // The public isn't offered texts, even from a test number.
    expect((await json('GET /api/appointments/slots')).texts).toBe(false)
    expect((await book('13:00', { phone: '801-555-0111' })).texted).toBe(false)
    const portal = (clock: string, phone: string) =>
      call('POST', '/api/portal/appointments', {
        cookie,
        body: { typeId: type.id, leaderId: bishop.id, startsAt: at(clock), name: 'Sam', phone, textsOk: true },
      })
    expect((await portal('14:00', '801-555-0100')).status).toBe(400)
    expect((await portal('14:00', '801-555-0111')).status).toBe(200)
    expect(twilio.sent.map((s) => s.form.To)).toEqual(Array(3).fill('+18015550111'))

    // Someone who agreed before, or who texted us, still isn't texted.
    await db.insert(appointments).values({ wardId: 1,
      name: 'Sam', phone: '801-555-0100', leaderId: bishop.id, leaderName: bishop.name, startsAt: at('16:00'), endsAt: at('16:30'), textsOk: true,
    })
    await textIn('Hello')
    const [{ id }] = await db.select().from(textThreads).where(eq(textThreads.mobile, SAM))
    expect(await (await call('GET', `/api/portal/messages/${id}`, { cookie })).json()).toMatchObject({ blocked: 'testing' })
    expect((await call('POST', `/api/portal/messages/${id}`, { cookie, body: { body: 'Hi' } })).status).toBe(409)
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 0, failed: [] })
    expect(twilio.sent).toHaveLength(3)
    expect((await outgoing()).every((t) => t.status !== 'simulated')).toBe(true)

    // Once it's on for everyone, they get what they missed.
    vi.stubEnv('TEXTING_TEST_NUMBERS', '')
    expect((await json('GET /api/appointments/slots')).texts).toBe(true)
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 2 })
    expect(twilio.sent[3].form).toMatchObject({ To: SAM, Body: expect.stringContaining('Reply STOP') })
  })

  it('to nobody if the test numbers can’t be read', async () => {
    const { book } = await bookable()
    vi.stubEnv('TEXTING_TEST_NUMBERS', 'oops')
    expect((await book('13:00')).texted).toBe(false)
    expect(twilio.sent).toEqual([])
  })

  it('nowhere without Twilio’s keys, and the real site doesn’t offer them', async () => {
    const { book } = await bookable()
    vi.stubEnv('TWILIO_AUTH_TOKEN', '')
    expect((await json('GET /api/appointments/slots')).texts).toBe(false)
    expect((await book('13:00')).texted).toBe(false)
    expect(await db.select().from(appointments)).toMatchObject([{ textsOk: false }])
    vi.stubEnv('VERCEL_ENV', '')
    expect((await json('GET /api/appointments/slots')).texts).toBe(true)
    await book('14:00')
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('the daily job', () => {
  it('runs only with the secret', async () => {
    expect((await app.request('/api/cron/daily')).status).toBe(401)
    expect((await daily('wrong')).status).toBe(401)
    vi.stubEnv('CRON_SECRET', '')
    expect((await daily('')).status).toBe(401)
    expect((await daily('undefined')).status).toBe(401)
  })

  it('adds missing reminders once, however often it runs', async () => {
    const { bishop } = await bookable()
    const book = (days: number, phone: string) =>
      db.insert(appointments).values({ wardId: 1,
        name: 'Sam',
        phone,
        leaderId: bishop.id,
        leaderName: bishop.name,
        startsAt: at('13:00', addDays(wardToday(), days)),
        endsAt: at('13:30', addDays(wardToday(), days)),
        textsOk: true,
      })
    await book(10, '801-555-0100')
    await book(60, '801-555-0111')
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 2, failed: [] })
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 0, failed: [] })
    await Promise.all([daily(), daily()])
    expect(twilio.live()).toHaveLength(2)
  })

  it('tries again after a passing failure, but not a bad number', async () => {
    const { book } = await bookable()
    twilio.next = [
      () => answer({ sid: 'SMa', status: 'accepted' }, 201),
      () => answer({ code: 20429 }, 429),
      () => answer({ code: 21614 }, 400),
    ]
    await book('13:00')
    await daily()
    expect(twilio.live()).toEqual([hoursBefore(at('13:00'), 24)])
  })

  it('forgets old texts, notes and links', async () => {
    const old = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    await textIn('Old')
    await textIn('New', { From: '+18015550111' })
    await db.update(textMessages).set({ createdAt: old(366) }).where(eq(textMessages.body, 'Old'))
    const row = { phone: '1', notes: 'Private', status: 'booked' as const }
    await db.insert(appointments).values([
      { wardId: 1, ...row, name: 'Long ago', startsAt: old(91), manageToken: 'a' },
      { wardId: 1, ...row, name: 'Lately', startsAt: old(89), manageToken: 'b' },
    ])
    expect(await (await daily()).json()).toMatchObject({ textsDeleted: 1, notesForgotten: 1, failed: [] })
    expect(await db.select().from(textThreads)).toMatchObject([{ mobile: '+18015550111' }])
    expect(await db.select().from(appointments).orderBy(appointments.id)).toMatchObject([
      { name: 'Long ago', notes: null, manageToken: null },
      { name: 'Lately', notes: 'Private', manageToken: 'b' },
    ])
  })
})

it('schedules only reminders Twilio will accept', () => {
  const now = new Date('2027-01-10T12:00:00Z')
  const inMinutes = (minutes: number) => remindersFor(new Date(now.getTime() + minutes * 60_000), now).map((r) => r.reminder)
  expect(inMinutes(70)).toEqual([])
  expect(inMinutes(80)).toEqual(['hour'])
  expect(inMinutes(24 * 60 + 20)).toEqual(['day', 'hour'])
  expect(inMinutes(35.5 * 24 * 60)).toEqual(['day'])
  expect(inMinutes(40 * 24 * 60)).toEqual([])
})
