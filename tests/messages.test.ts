import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { appointments, appointmentTypeLeaders, appointmentTypes, heGroupMembers, heGroups, leaderHours, leaders, members, portalUsers, textLog, textMessages, textNumbers, textSignups, textStops, textThreads } from '../server/schema.ts'
import { keywordIn, remindersFor, whyNotSent } from '../shared/texting.ts'
import { addDays, sayDate, sayTime, sayWhen, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { sendWaiting } from '../server/queue.ts'
import { bird, hook, lost, NUMBERS, offline, refuse, SITE, startBird, textIn as birdTextIn, update } from './bird.ts'
import { addAccount, call, json, leader, linkIn, resetDatabase, signIn, signUpPhones } from './helpers.ts'

const SAM = '+18015550100'
const DAY = addDays(wardToday(), 7)
const at = (clock: string, day = DAY) => wardInstant(day, clock)

beforeEach(async () => {
  await resetDatabase()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await startBird()
  await signUpPhones([SAM, '+18015550111', '+18015550122'])
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const textIn = (text: string, options: Parameters<typeof birdTextIn>[2] & { from?: string } = {}) => birdTextIn(options.from ?? SAM, text, options)

const daily = (secret = 'a-long-enough-secret') =>
  app.request('/api/cron/daily', { headers: { Authorization: `Bearer ${secret}` } })

const texts = () => db.select().from(textMessages).orderBy(asc(textMessages.id))
const outgoing = async () => (await texts()).filter((t) => t.direction === 'out')
/** When each text that's waiting will go. */
const live = async () => (await texts()).filter((t) => t.status === 'waiting').map((t) => t.sendAt!.toISOString()).sort()

/** A bishop with hours a week from today, and a function that books with him. */
async function bookable() {
  const [bishop] = await db.insert(leaders).values({ wardId: 1, name: 'Bishop Lee', calling: 'Bishop', takesAppointments: true, breakMinutes: 0 }).returning()
  const [type] = await db.insert(appointmentTypes).values({ wardId: 1, slug: 'x', name: 'Temple recommend', minutes: 30 }).returning()
  await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: type.id, leaderId: bishop.id })
  await db.insert(leaderHours).values({ wardId: 1, leaderId: bishop.id, weekday: weekday(DAY), starts: '13:00', ends: '18:00' })
  const book = (clock: string, extra: object = {}) =>
    json('POST /api/appointments/book', {
      body: { typeId: type.id, startsAt: at(clock), name: 'Sam', phone: '801-555-0100', notes: 'Private note', ...extra },
    })
  return { bishop, type, book }
}
const hoursBefore = (instant: Date, hours: number) =>
  new Date(instant.getTime() - hours * 60 * 60 * 1000).toISOString()

describe('booking with texts', () => {
  it('sends a confirmation and saves both reminders for later', async () => {
    const { book } = await bookable()
    const { manageToken } = await book('13:00')
    expect(bird.sent).toHaveLength(1)
    const [, day, hour] = await outgoing()
    const when = `${sayDate(at('13:00'))} at 1:00 PM`
    expect(bird.sent[0]).toMatchObject({ from: NUMBERS.executive_secretary, to: SAM, category: 'transactional', metadata: { text: 'production-2' }, key: 'production-2-0' })
    const link = /\S+\/s\/\w+/.exec(bird.sent[0].text)![0]
    expect(await linkIn(link)).toBe(`${SITE}/${FIRST_WARD}/appt/change#${manageToken}`)
    expect(bird.sent[0].text).toBe(
      `Test Exec Sec: You're booked for ${when}. Details: ${link} Save this number as Test Executive Secretary. Reply STOP to opt out.`,
    )
    expect(await live()).toEqual([hoursBefore(at('13:00'), 24), hoursBefore(at('13:00'), 1)])
    expect(hour).toMatchObject({
      body: `Test Exec Sec: Reminder: your appointment is ${when}. Details: ${link}`,
      ...{ template: 'appointment_reminder', templateVersion: 1, edited: false },
    })
    for (const body of [bird.sent[0].text, day.body, hour.body]) {
      expect(body).not.toMatch(/Temple|Private note|Bishop/)
      // One unusual character more than doubles what a text costs.
      expect(body).toMatch(/^[\x20-\x7e\n]*$/)
    }
    expect((await outgoing()).map((t) => t.status)).toEqual(['queued', 'waiting', 'waiting'])
  })

  it('texts nobody who hasn’t signed up, who turned these off, or whose number can’t be read', async () => {
    const { book } = await bookable()
    await book('13:00', { phone: '801-555-0199' })
    await book('14:00', { phone: '555-0100' })
    await db.update(textSignups).set({ offCategories: ['appointments'] }).where(eq(textSignups.mobile, SAM))
    await book('15:00')
    await db.update(textSignups).set({ offCategories: [], offGroups: ['executive_secretary'] }).where(eq(textSignups.mobile, SAM))
    await book('16:00')
    expect(bird.sent).toEqual([])
    expect(await texts()).toEqual([])
    expect(await db.select().from(appointments)).toHaveLength(4)
  })

  it('doesn’t tell someone who types a phone whether it gets texts', async () => {
    const { book } = await bookable()
    expect((await book('13:00')).texted).toBe(false)
    expect(bird.sent).toHaveLength(1)
  })

  it('still books when Bird is down or refuses', async () => {
    const { book } = await bookable()
    bird.next = [offline, offline]
    await book('13:00')
    bird.next = [refuse(422, 'E12087')]
    await book('14:00', { phone: '801-555-0111' })
    expect((await outgoing()).filter((t) => !t.reminder).map((t) => [t.status, t.error])).toEqual([['unknown', null], ['failed', 'invalid_destination']])
    expect(await db.select().from(appointments)).toHaveLength(2)
    expect(bird.sent).toEqual([])
  })

  it('replaces the reminders when the appointment moves, and cancels them when it’s cancelled', async () => {
    const { book } = await bookable()
    const { manageToken } = await book('13:00')
    const link = `/api/appointments/manage/${manageToken}`
    expect((await call('PUT', link, { body: { startsAt: at('15:00') } })).status).toBe(200)
    expect(await live()).toEqual([hoursBefore(at('15:00'), 24), hoursBefore(at('15:00'), 1)])
    expect(bird.sent.at(-1)!.text).toMatch(/^Test Exec Sec: Your appointment was changed\. New time: \S+$/)
    expect((await outgoing()).findLast((t) => t.reminder)!.body).toContain(sayTime(at('15:00')))

    // Back to the first time: reminders cancelled earlier don't block new ones.
    expect((await call('PUT', link, { body: { startsAt: at('13:00') } })).status).toBe(200)
    expect(await live()).toEqual([hoursBefore(at('13:00'), 24), hoursBefore(at('13:00'), 1)])

    expect((await call('DELETE', link)).status).toBe(200)
    expect(await live()).toEqual([])
    expect(bird.sent.at(-1)!.text).toMatch(new RegExp(`^Test Exec Sec: Your ${sayDate(at('13:00'))} appointment is canceled\\. Rebook: \\S+$`))
    expect(await linkIn(bird.sent.at(-1)!.text)).toBe(`${SITE}/${FIRST_WARD}/appt`)
  })

  it('stops texting a number that has had too many, without failing the booking', async () => {
    const { book } = await bookable()
    const { manageToken } = await book('13:00')
    for (let i = 0; i < 12; i++) {
      const res = await call('PUT', `/api/appointments/manage/${manageToken}`, { body: { startsAt: at(i % 2 ? '13:00' : '14:00') } })
      expect(res.status).toBe(200)
    }
    expect(bird.sent).toHaveLength(10)
    // The reminders still follow the appointment.
    expect(await live()).toEqual([hoursBefore(at('13:00'), 24), hoursBefore(at('13:00'), 1)])
  })
})

describe('leaders booking, moving and cancelling', () => {
  it('texts only when they choose to, and always fixes the reminders', async () => {
    const { bishop, type } = await bookable()
    const { cookie } = await leader('secretary')
    const body = { typeId: type.id, leaderId: bishop.id, startsAt: at('13:00'), name: 'Sam', phone: '801-555-0100' }
    await json('POST /api/portal/appointments', { cookie, body })
    expect(bird.sent).toHaveLength(1)

    const move = { leaderId: bishop.id, startsAt: at('16:00'), notify: false }
    expect((await call('PUT', '/api/portal/appointments/1', { cookie, body: move })).status).toBe(200)
    expect(bird.sent).toHaveLength(1)
    expect(await live()).toEqual([hoursBefore(at('16:00'), 24), hoursBefore(at('16:00'), 1)])

    expect((await call('DELETE', '/api/portal/appointments/1?notify=no', { cookie })).status).toBe(200)
    expect(bird.sent).toHaveLength(1)
    expect(await live()).toEqual([])

    await json('POST /api/portal/appointments', { cookie, body: { ...body, phone: '801-555-0199' } })
    expect(bird.sent).toHaveLength(1)
    expect(await live()).toEqual([])
  })
})

describe('texts from people', () => {
  it('are refused unless Bird signed them in the last few minutes', async () => {
    const data = { sms_id: 'sms_x', from: SAM, to: NUMBERS.ward, text: 'Hi' }
    const old = new Date(Date.now() - 6 * 60 * 1000)
    const bad = {
      none: { signature: '' },
      nonsense: { signature: 'v1,abc' },
      'another secret': { secret: `whsec_${Buffer.from('other').toString('base64')}` },
      'other contents': { sentBody: JSON.stringify({ type: 'sms.received', data: { ...data, text: 'Bye' } }) },
      'an old one, sent again': { signedAt: old },
      'one from the future': { signedAt: new Date(Date.now() + 6 * 60 * 1000) },
    }
    for (const [why, options] of Object.entries(bad)) expect((await hook('sms.received', data, options)).status, why).toBe(403)
    expect(await texts()).toEqual([])
    vi.stubEnv('BIRD_WEBHOOK_SECRET', '')
    expect((await hook('sms.received', data)).status).toBe(503)
  })

  it('are ignored when they’re new to us or came to a number that isn’t ours', async () => {
    expect((await hook('sms.something_new', {})).status).toBe(204)
    expect((await hook('sms.received', { sms_id: 'x', from: SAM, to: '+18015558888', text: 'STOP' })).status).toBe(204)
    expect((await hook('sms.received', {})).status).toBe(400)
    expect(await texts()).toEqual([])
    expect(await db.select().from(textStops)).toEqual([])
  })

  it('are saved once, however often Bird sends them, and get no automatic answer', async () => {
    await db.insert(members).values({ wardId: 1, name: 'Sam', phone: '801-555-0100', mobile: SAM })
    await textIn('Can I come at 2?\0', { id: 'sms_same' })
    await Promise.all([1, 2].map(() => textIn('Can I come at 2?', { id: 'sms_same' })))
    await textIn('', { media: [{ mime_type: 'image/png', url: null }, { id: 'smf_a', mime_type: 'image/png' }] })
    expect(await texts()).toMatchObject([
      { direction: 'in', body: 'Can I come at 2?', pictures: 0 },
      { direction: 'in', body: '', pictures: 2, media: [{ id: 'smf_a', type: 'image/png' }] },
    ])
    expect(await db.select().from(textThreads)).toMatchObject([{ mobile: SAM, memberId: 1 }])
    expect(bird.sent).toEqual([])
  })

  describe('with pictures', () => {
    const media = [{ id: 'smf_a', mime_type: 'image/jpeg' }, { id: 'smf_b', mime_type: 'video/mp4' }, { id: 'smf_c', mime_type: 'image/svg+xml' }]
    const list = '/api/portal/texts/1/media'
    const open = (id: string, headers: Record<string, string>) =>
      app.request(`/api/wards/${FIRST_WARD}${list.slice(4)}/file?file=${encodeURIComponent(id)}`, { headers })

    it('get them from Bird when a leader looks, and never pass on something that could run', async () => {
      const { cookie } = await leader('bishopric')
      await textIn('Look', { id: 'sms_mms', media })
      bird.files = { smf_a: ['image/jpeg', 'jpeg'], smf_b: ['video/mp4', 'mp4'], smf_c: ['image/svg+xml', '<svg onload="alert(1)"/>'], smf_other: ['image/png', 'someone else’s'] }
      expect(await (await call('GET', list, { cookie })).json()).toEqual([
        { file: 'smf_a', kind: 'image' },
        { file: 'smf_b', kind: 'video' },
        { file: 'smf_c', kind: 'other' },
      ])
      const picture = await open('smf_a', { Cookie: cookie })
      expect([picture.status, await picture.text()]).toEqual([200, 'jpeg'])
      expect(Object.fromEntries(picture.headers)).toMatchObject({
        'content-type': 'image/jpeg',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=3600',
      })
      const video = await open('smf_b', { Cookie: cookie, Range: 'bytes=0-1' })
      expect([video.status, video.headers.get('content-range')]).toEqual([206, 'bytes 0-1/3'])
      expect(bird.asked.at(-1)!.headers.Range).toBe('bytes=0-1')
      expect((await open('smf_c', { Cookie: cookie })).status).toBe(404)

      // Nobody else, and nothing but a file, whatever the address says.
      const before = bird.asked.length
      expect((await open('smf_a', {})).status).toBe(401)
      const { cookie: clerk } = await leader('activities')
      expect((await open('smf_a', { Cookie: clerk })).status).toBe(403)
      for (const id of ['', '../../messages', 'smf_a/../x', 'smf_other']) expect((await open(id, { Cookie: cookie })).status, id).toBe(404)
      expect(bird.asked).toHaveLength(before)
    })

    it('are just missing when Bird can’t be reached', async () => {
      const { cookie } = await leader('bishopric')
      await textIn('Look', { media })
      vi.stubGlobal('fetch', async () => Promise.reject(new Error('down')))
      expect((await open('smf_a', { Cookie: cookie })).status).toBe(404)
    })
  })

  it('STOP ends every text from that number, even for a new member record, until START', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('bishopric')
    await book('13:00')
    await textIn('Stop.')
    expect(await live()).toEqual([])
    const before = bird.sent.length

    await book('14:00')
    expect((await call('POST', '/api/portal/messages/1', { cookie, body: { body: 'Hi' } })).status).toBe(409)
    await daily()
    await sendWaiting()
    expect(bird.sent).toHaveLength(before)
    const { bookings } = await json('GET /api/portal/appointments', { cookie })
    expect(bookings.map((b) => b.textsOk)).toEqual([false, false])

    // Deleting them and adding them again doesn't undo it.
    const member = { name: 'Sam', phone: '801-555-0100' }
    const { id } = await json('POST /api/portal/members', { cookie, body: member })
    await call('DELETE', `/api/portal/members/${id}`, { cookie })
    await json('POST /api/portal/members', { cookie, body: member })
    expect(await json('GET /api/portal/members', { cookie })).toMatchObject([{ name: 'Sam', optedOut: true }])

    await textIn('START')
    await book('15:00')
    expect(bird.sent).toHaveLength(before + 1)
  })

  it('STOP to one number leaves the other three alone', async () => {
    const { cookie: elders } = await leader('elders_quorum')
    const { cookie: bishop } = await leader('bishopric')
    await db.insert(members).values({ wardId: 1, name: 'Sam', phone: '801-555-0100', mobile: SAM, organization: 'elders_quorum' })
    await textIn('STOP', { to: 'elders_quorum' })
    const test = (cookie: string, typeId: number | null = null) => call('POST', '/api/portal/outreach/test', { cookie, body: { body: 'Hi', memberId: 1, typeId } })
    expect((await test(elders)).status).toBe(409)
    expect((await test(bishop)).status).toBe(200)
    // News for the ward goes from the Ward number.
    expect(bird.sent).toMatchObject([{ from: NUMBERS.ward, text: expect.stringMatching(/^Test Ward: Hi - bishopric Save this number as Test Ward\. /) }])
    await textIn('STOP', { to: 'ward' })
    expect((await test(bishop)).status).toBe(409)
    // Bird says who opted out some other way, like with their carrier.
    await hook('sms_suppression.created', { destination: SAM, originator: NUMBERS.relief_society, reason: 'carrier_opted_out' })
    expect((await db.select().from(textStops)).map((s) => s.group).sort()).toEqual(['elders_quorum', 'relief_society', 'ward'])
  })

  it('STOP from one person says nothing about anyone else', async () => {
    const { cookie } = await leader('bishopric')
    await db.insert(members).values(['0100', '0111', '0122'].map((n) => ({ wardId: 1, name: `Person ${n}`, phone: `801-555-${n}`, mobile: `+1801555${n}` })))
    for (const to of ['executive_secretary', 'ward'] as const) await textIn('STOP', { to })
    expect((await json('GET /api/portal/members', { cookie })).map((m) => [m.name, m.optedOut])).toEqual([['Person 0100', true], ['Person 0111', false], ['Person 0122', false]])
    expect((await json('GET /api/portal/outreach/people', { cookie })).people.map((p) => p.blocked)).toEqual(['opted_out', null, null])
  })

  it('go by when STOP and START were sent, not when they arrive', async () => {
    const ago = (minutes: number) => ({ at: new Date(Date.now() - minutes * 60_000) })
    const stopped = async () => (await db.select().from(textStops)).map((s) => s.stopped)
    await textIn('START', ago(1))
    await textIn('STOP', ago(2))
    expect(await stopped()).toEqual([false])
    await textIn('STOP')
    await textIn('START', ago(1))
    expect(await stopped()).toEqual([true])
  })

  it('knows the words that opt out', () => {
    expect(['stop', ' Unsubscribe ', 'Opt  out', 'STOP!', 'START', 'Please stop by', 'Help'].map(keywordIn)).toEqual(['STOP', 'STOP', 'STOP', 'STOP', 'START', null, 'HELP'])
  })
})

describe('delivery updates', () => {
  // Text 1 is the line about the booking, so the confirmation is 2 and the reminders are 3 and 4.
  const status = async (id: number) => (await db.select().from(textMessages).where(eq(textMessages.id, id)))[0]

  it('only move a text forward, in whatever order they arrive', async () => {
    const { book } = await bookable()
    await book('13:00')
    const [sent] = bird.sent
    expect((await update('delivered', sent)).status).toBe(204)
    await update('sent', sent)
    await update('accepted', sent)
    expect((await status(2)).status).toBe('delivered')
    // An update for another text, or another copy of the site, can't change this one.
    await update('failed', { id: 'sms_other', metadata: { text: 'production-2' } })
    await update('delivered', { id: 'sms_other', metadata: { text: 'preview-3' } })
    expect([(await status(2)).status, (await status(3)).status]).toEqual(['delivered', 'waiting'])
    // Lines about appointments aren't texts, so nothing changes them.
    await update('delivered', { id: 'sms_line', metadata: { text: 'production-1' } })
    expect((await status(1)).status).toBe('received')
    expect((await update('sent', { id: 'sms_none', metadata: { text: 'production-999' } })).status).toBe(204)
  })

  it('settle a text we never got an answer about, with or without our name for it', async () => {
    const { book } = await bookable()
    bird.next = [offline, offline]
    await book('13:00')
    expect((await status(2)).status).toBe('unknown')
    await update('sent', { id: 'sms_late', metadata: { text: 'production-2' } })
    expect(await status(2)).toMatchObject({ status: 'sent', providerId: 'sms_late' })
    await update('delivered', { id: 'sms_late' })
    expect((await status(2)).status).toBe('delivered')
  })

  it('say why one failed, and treat “opted out” as STOP', async () => {
    const { book } = await bookable()
    await book('13:00')
    await update('undelivered', bird.sent[0], 'recipient_opted_out')
    expect(await status(2)).toMatchObject({ status: 'failed', error: 'recipient_opted_out' })
    expect(await db.select().from(textStops)).toMatchObject([{ group: 'executive_secretary', mobile: SAM, stopped: true }])
    expect(await live()).toEqual([])
    expect(whyNotSent('recipient_opted_out')).toBe('they replied STOP.')
    expect(whyNotSent('E12345')).toBe('something went wrong (E12345).')
  })
})

describe('sending', () => {
  const first = async () => (await outgoing())[0]

  it('asks again when an answer is lost, and still sends once', async () => {
    const { book } = await bookable()
    bird.next = [lost]
    await book('13:00')
    expect(bird.sent).toHaveLength(1)
    expect(await first()).toMatchObject({ status: 'queued', providerId: 'sms_1' })
  })

  it('never sends one again when we can’t tell, even if the second answer is no', async () => {
    const { book } = await bookable()
    bird.next = [lost, refuse(422, 'E12099')]
    await book('13:00')
    expect((await first()).status).toBe('unknown')
    await sendWaiting()
    await daily()
    expect(bird.sent).toHaveLength(1)
  })

  it('waits as long as Bird says when it’s busy, then gives up', async () => {
    const { book } = await bookable()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
    bird.next = [refuse(429, 'E01003', { 'Retry-After': '120' })]
    await book('13:00')
    expect(await first()).toMatchObject({ status: 'waiting', tries: 1 })
    await sendWaiting()
    expect(bird.sent).toEqual([])
    vi.setSystemTime(Date.now() + 121_000)
    bird.next = Array(4).fill(refuse(503, 'E01033'))
    for (let i = 0; i < 4; i++) {
      await sendWaiting()
      vi.setSystemTime(Date.now() + 61_000)
    }
    expect(await first()).toMatchObject({ status: 'failed', error: 'busy' })
    await sendWaiting()
    expect(bird.sent).toEqual([])
  })

  it('says why Bird refused, and saves an opt-out we didn’t know about', async () => {
    const { book } = await bookable()
    bird.next = [refuse(402, 'E00001')]
    await book('13:00')
    expect((await first()).error).toBe('insufficient_balance')
    bird.next = [refuse(422, 'E12077')]
    await book('14:00', { phone: '801-555-0111' })
    expect(await db.select().from(textStops)).toMatchObject([{ mobile: '+18015550111', stopped: true }])
  })

  it('sends nothing from a group without a number', async () => {
    const { book } = await bookable()
    await db.delete(textNumbers)
    expect((await book('13:00')).texted).toBe(false)
    expect((await first()).error).toBe('no_number')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('uses a ward’s own number if it has one', async () => {
    const { book } = await bookable()
    await db.update(textNumbers).set({ wardId: 1 }).where(eq(textNumbers.group, 'ward'))
    await db.delete(textNumbers).where(eq(textNumbers.group, 'elders_quorum'))
    await db.update(textNumbers).set({ group: 'executive_secretary' }).where(eq(textNumbers.group, 'ward'))
    await book('13:00')
    expect(bird.sent[0].from).toBe(NUMBERS.ward)
  })
})

describe('reminders', () => {
  const goTo = (when: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(when) })

  it('go out once when they’re due, however many jobs run at once', async () => {
    const { book } = await bookable()
    await book('13:00')
    await sendWaiting()
    expect(bird.sent).toHaveLength(1)
    goTo(hoursBefore(at('13:00'), 24))
    await Promise.all([sendWaiting(), sendWaiting(), sendWaiting()])
    expect(bird.sent).toHaveLength(2)
    expect(bird.sent[1].text).toMatch(/^Test Exec Sec: Reminder: /)
    expect(await live()).toEqual([hoursBefore(at('13:00'), 1)])
  })

  it('are dropped if the job was away too long, or the appointment is over or cancelled', async () => {
    const { book } = await bookable()
    await book('13:00')
    await book('15:00', { phone: '801-555-0111' })
    await book('16:00', { phone: '801-555-0122' })
    // As if something other than the site changed it.
    await db.update(appointments).set({ status: 'cancelled' }).where(eq(appointments.id, 3))
    goTo(hoursBefore(at('15:00'), 0.9))
    await sendWaiting()
    expect(bird.sent.slice(3).map((s) => s.to)).toEqual(['+18015550111'])
    expect(await live()).toEqual([hoursBefore(at('16:00'), 1)])
    goTo(hoursBefore(at('16:00'), 1))
    await sendWaiting()
    expect(bird.sent).toHaveLength(4)
    expect(await live()).toEqual([])
  })

  it('aren’t sent to someone who stopped, and nothing reads the database while texting is off', async () => {
    const { book } = await bookable()
    await book('13:00')
    goTo(hoursBefore(at('13:00'), 24))
    vi.stubEnv('LIVE_SMS_ENABLED', '')
    globalThis.queryLog = []
    await sendWaiting()
    expect(globalThis.queryLog).toEqual([])
    globalThis.queryLog = undefined
    vi.stubEnv('LIVE_SMS_ENABLED', 'on')
    await db.insert(textStops).values({ group: 'executive_secretary', mobile: SAM, stopped: true, at: new Date() })
    await sendWaiting()
    expect(bird.sent).toHaveLength(1)
  })
})

describe('the inbox', () => {
  it('keeps unread separate for each leader', async () => {
    const { cookie } = await leader('secretary')
    await addAccount('bishopric')
    const other = await signIn('bishopric@example.com')
    await textIn('One')
    await textIn('Two', { from: '+18015550111' })
    const unread = async (who: string) => (await json('GET /api/portal/messages', { cookie: who })).threads.filter((t) => t.unread).map((t) => t.last.body)
    expect(await unread(cookie)).toEqual(['Two', 'One'])
    await call('POST', '/api/portal/messages/1/read', { cookie, body: { lastMessageId: 1 } })
    expect(await unread(cookie)).toEqual(['Two'])
    expect(await unread(other)).toEqual(['Two', 'One'])

    await textIn('Three')
    expect(await unread(cookie)).toEqual(['Three', 'Two'])
    // A slow request about an older text doesn't bring the dot back.
    await json('POST /api/portal/messages/read', { cookie, body: {} })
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
    expect(bird.sent.map((s) => s.text)).toEqual([
      'Test Exec Sec: Yes, at 2. - secretary Save this number as Test Executive Secretary. Reply STOP to opt out.',
      'See you then.',
    ])
    const res = await call('GET', '/api/portal/messages/1', { cookie })
    expect(await res.json()).toMatchObject({
      name: null,
      blocked: null,
      messages: [{ direction: 'in' }, { direction: 'out', authorName: 'secretary' }, { body: 'See you then.' }],
    })
  })

  it('answers from the number they texted', async () => {
    const { cookie } = await leader('secretary')
    await textIn('What time is church?', { to: 'ward' })
    await call('POST', '/api/portal/messages/1', { cookie, body: { body: '10:20' } })
    expect(bird.sent).toMatchObject([{ from: NUMBERS.ward }])
  })

  it('doesn’t let leaders text someone who left, or who turned off direct messages and didn’t text first', async () => {
    const { book } = await bookable()
    const { cookie } = await leader('secretary')
    await book('13:00')
    const thread = async () => (await (await call('GET', '/api/portal/messages/1', { cookie })).json()) as { blocked: string | null }
    const reply = () => call('POST', '/api/portal/messages/1', { cookie, body: { body: 'Hi' } })
    const change = (to: Partial<typeof textSignups.$inferInsert>) => db.update(textSignups).set(to).where(eq(textSignups.mobile, SAM))
    expect((await thread()).blocked).toBeNull()
    await change({ offCategories: ['direct'] })
    expect((await thread()).blocked).toBe('turned_off')
    expect((await reply()).status).toBe(409)
    await textIn('Can I ask something?')
    expect((await thread()).blocked).toBeNull()
    expect((await reply()).status).toBe(200)
    await change({ leftAt: new Date() })
    expect((await thread()).blocked).toBe('no_consent')
    expect((await reply()).status).toBe(409)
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

    // Two people with one number: we can't tell who is texting. It doesn't matter who was added first.
    await add('Ann Poe', '801-555-0122')
    await textIn('Hello', { from: '+18015550122' })
    expect(await thread()).toMatchObject({ name: 'Ann Poe', memberId: expect.any(Number) })
    await add('Ben Poe', '801-555-0122')
    expect(await thread()).toMatchObject({ name: 'Ann or Ben', memberId: null })
    expect(await json('GET /api/portal/messages/2' as 'GET /api/portal/messages/:id', { cookie })).toMatchObject({ name: 'Ann or Ben', member: null })
    await add('Ann Lee', '801-555-0122')
    expect((await thread()).name).toBe('Ann Poe or Ben Poe or Ann Lee')
  })

  it('keeps one conversation for each number, and marks one inbox as read', async () => {
    const { cookie } = await leader('secretary')
    await textIn('For the bishop')
    await textIn('For the ward', { to: 'ward' })
    const threads = async () => (await json('GET /api/portal/messages', { cookie })).threads.map((t) => [t.group, t.unread])
    expect(await threads()).toEqual([['ward', true], ['executive_secretary', true]])
    await json('POST /api/portal/messages/read', { cookie, body: { group: 'ward' } })
    expect(await threads()).toEqual([['ward', false], ['executive_secretary', true]])
    await json('POST /api/portal/messages/read', { cookie, body: {} })
    expect(await threads()).toEqual([['ward', false], ['executive_secretary', false]])
  })

  it('can be assigned to someone who can open it, and marked done until they text again', async () => {
    const { cookie, account } = await leader('secretary')
    const clerk = await addAccount('clerk')
    const elders = await addAccount('elders_quorum')
    await textIn('One')
    const seen = async () => (await json('GET /api/portal/messages', { cookie })).threads[0]
    const assign = async (userId: number | null) => (await call('PUT', '/api/portal/messages/1/assign', { cookie, body: { userId } })).status
    for (const other of [clerk, elders]) expect(await assign(other.id)).toBe(404)
    expect(await assign(account.id)).toBe(200)
    expect(await seen()).toMatchObject({ assigned: 'secretary', mine: true, done: false })

    const done = (doneTo: number | null) => json('PUT /api/portal/messages/1/done' as 'PUT /api/portal/messages/:id/done', { cookie, body: { doneTo } })
    await done(1)
    expect((await seen()).done).toBe(true)
    await textIn('Two')
    expect((await seen()).done).toBe(false)
    // The leader hadn't seen "Two" when they clicked.
    await done(1)
    expect((await seen()).done).toBe(false)
    await done(2)
    await done(null)
    expect((await seen()).done).toBe(false)
    expect(await assign(null)).toBe(200)
    expect(await seen()).toMatchObject({ assigned: null, mine: false })
  })

  it('logs who opened a conversation, once an hour, and who wrote in it', async () => {
    const { cookie, account } = await leader('secretary')
    await textIn('Hi')
    const open = () => call('GET', '/api/portal/messages/1', { cookie })
    await open()
    await open()
    await call('POST', '/api/portal/messages/1', { cookie, body: { body: 'Hello' } })
    const log = async () => (await db.select().from(textLog).orderBy(textLog.id)).map((l) => [l.userName, l.action])
    expect(await log()).toEqual([['secretary', 'viewed'], ['secretary', 'sent']])
    // It still says who after their account is gone.
    await db.delete(portalUsers).where(eq(portalUsers.id, account.id))
    expect(await log()).toEqual([['secretary', 'viewed'], ['secretary', 'sent']])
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
    expect((await call('DELETE', '/api/portal/members/1', { cookie })).status).toBe(200)
    expect(await live()).toEqual([])
    expect(await texts()).toEqual([])
    await daily()
    expect(await live()).toEqual([])
    expect(await db.select().from(appointments)).toMatchObject([{ name: 'Sam', status: 'booked', memberId: null }])
  })
})

describe('where texts really go', () => {
  it('only to test numbers anywhere but the real site, even if it says on', async () => {
    const { book } = await bookable()
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('TEXTING_TEST_NUMBERS', '801-555-0199, (801) 555-0111')
    await book('13:00')
    expect(bird.sent).toEqual([])
    expect((await outgoing()).map((t) => t.status)).toEqual(['simulated', 'waiting', 'waiting'])
    await book('14:00', { phone: '801-555-0111' })
    expect(bird.sent).toHaveLength(1)
  })

  it('only to test numbers on the real site while it’s being tested, and saves nothing for anyone else', async () => {
    const { bishop, type, book } = await bookable()
    const { cookie } = await leader('bishopric')
    vi.stubEnv('LIVE_SMS_ENABLED', 'test')
    vi.stubEnv('TEXTING_TEST_NUMBERS', '801-555-0111')
    // The public isn't offered texts, even from a test number.
    expect((await json('GET /api/appointments/slots')).texts).toBe(false)
    await book('13:00', { phone: '801-555-0111' })
    const portal = (clock: string, phone: string) =>
      call('POST', '/api/portal/appointments', {
        cookie,
        body: { typeId: type.id, leaderId: bishop.id, startsAt: at(clock), name: 'Sam', phone },
      })
    expect((await portal('17:00', '801-555-0100')).status).toBe(200)
    expect((await portal('14:00', '801-555-0111')).status).toBe(200)
    expect(bird.sent.map((s) => s.to)).toEqual(['+18015550111', '+18015550111'])

    // Someone who agreed before, or who texted us, still isn't texted.
    await db.insert(appointments).values({ wardId: 1,
      name: 'Sam', phone: '801-555-0100', leaderId: bishop.id, leaderName: bishop.name, startsAt: at('16:00'), endsAt: at('16:30'), textsOk: true,
    })
    await textIn('Hello')
    const [{ id }] = await db.select().from(textThreads).where(eq(textThreads.mobile, SAM))
    expect(await (await call('GET', `/api/portal/messages/${id}`, { cookie })).json()).toMatchObject({ blocked: 'testing' })
    expect((await call('POST', `/api/portal/messages/${id}`, { cookie, body: { body: 'Hi' } })).status).toBe(409)
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 0, failed: [] })
    expect(bird.sent).toHaveLength(2)

    // Once it's on for everyone, they get what they missed.
    vi.stubEnv('LIVE_SMS_ENABLED', 'on')
    expect((await json('GET /api/appointments/slots')).texts).toBe(true)
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 4 })
    expect((await outgoing()).filter((t) => t.status === 'waiting').some((t) => t.body.includes('Reply STOP'))).toBe(true)
  })

  it('to nobody while testing if the test numbers are missing or can’t be read', async () => {
    const { book } = await bookable()
    vi.stubEnv('LIVE_SMS_ENABLED', 'test')
    for (const numbers of ['', 'oops']) {
      vi.stubEnv('TEXTING_TEST_NUMBERS', numbers)
      await book(numbers ? '13:00' : '14:00')
    }
    expect(bird.sent).toEqual([])
  })

  it('nowhere unless LIVE_SMS_ENABLED says so and every setting is there, and the real site doesn’t offer them', async () => {
    const { book } = await bookable()
    const off = { LIVE_SMS_ENABLED: ['', 'yes', 'true', 'ON'], BIRD_API_KEY: ['', 'abc'], BIRD_WEBHOOK_SECRET: [''], APP_URL: [''] }
    for (const [name, values] of Object.entries(off)) {
      const before = process.env[name]!
      for (const value of values) {
        vi.stubEnv(name, value)
        expect((await json('GET /api/appointments/slots')).texts, `${name}=${value}`).toBe(false)
      }
      vi.stubEnv(name, before)
    }
    vi.stubEnv('LIVE_SMS_ENABLED', '')
    await book('13:00')
    expect(await texts()).toEqual([])
    vi.stubEnv('VERCEL_ENV', '')
    expect((await json('GET /api/appointments/slots')).texts).toBe(true)
    await book('14:00')
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(hoursBefore(at('14:00'), 24)) })
    await sendWaiting()
    expect((await outgoing()).map((t) => t.status)).toEqual(['simulated', 'simulated', 'waiting'])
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
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 4, failed: [] })
    expect(await (await daily()).json()).toMatchObject({ remindersSet: 0, failed: [] })
    await Promise.all([daily(), daily()])
    expect(await live()).toHaveLength(4)
  })

  it('gives up on a text the server stopped partway through', async () => {
    const { book } = await bookable()
    await book('13:00')
    await db.update(textMessages).set({ providerId: null, claimedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }).where(eq(textMessages.id, 2))
    await daily()
    expect((await outgoing())[0].status).toBe('unknown')
  })

  it('forgets old texts, notes and links', async () => {
    const old = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    await textIn('Old')
    await textIn('New', { from: '+18015550111' })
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

it('sets only reminders that are worth sending', () => {
  const now = new Date('2027-01-10T12:00:00Z')
  const inMinutes = (minutes: number) => remindersFor(new Date(now.getTime() + minutes * 60_000), now).map((r) => r.reminder)
  expect(inMinutes(70)).toEqual([])
  expect(inMinutes(80)).toEqual(['hour'])
  expect(inMinutes(24 * 60 + 20)).toEqual(['day', 'hour'])
  expect(inMinutes(90 * 24 * 60)).toEqual(['day', 'hour'])
})
