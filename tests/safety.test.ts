import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settled } from '../server/after.ts'
import { dailyJob } from '../server/daily.ts'
import { db } from '../server/db.ts'
import { sendWaiting } from '../server/queue.ts'
import { checkForSpikes } from '../server/safety.ts'
import { appointments, appointmentTypes, members, outreachRecipients, phoneSessions, textMessages, textReports, textSignups, textStops, textThreads, wards } from '../server/schema.ts'
import { scheduleReminders, sendText } from '../server/texting.ts'
import type { PauseInput } from '../shared/inputs.ts'
import { DAY_LIMITS, spikesIn } from '../shared/texting.ts'
import { wardInstant, wardToday } from '../shared/time.ts'
import { createHash } from 'node:crypto'
import { bird, NUMBERS, refuse, SITE, startBird, textIn } from './bird.ts'
import { addAccount, call, json, leader, resetDatabase, signIn, signUpPhones } from './helpers.ts'

const SAM = '+18015550100'
const OWNER = '+18015550999'
const HOUR = 60 * 60 * 1000
const mobiles = Array.from({ length: 6 }, (_, i) => `+1801555010${i}`)

let bishop = ''
let owner = ''
let bishopId = 0

beforeEach(async () => {
  await resetDatabase()
  vi.useFakeTimers({ toFake: ['Date'], now: wardInstant(wardToday(), '12:00') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await startBird({ SITE_OWNER_MOBILE: OWNER })
  await signUpPhones(mobiles)
  await db.insert(members).values(mobiles.map((mobile, i) => ({ wardId: 1, name: `Member ${i}`, phone: mobile, mobile })))
  const { account, cookie } = await leader('bishopric')
  bishop = cookie
  bishopId = account.id
  await addAccount('site_owner', { email: 'owner@example.com' })
  owner = await signIn('owner@example.com')
})
afterEach(async () => {
  await settled()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const ward = async () => (await db.select().from(wards).where(eq(wards.id, 1)))[0]
const pause = (which: PauseInput) => json('PUT /api/portal/text-pauses', { cookie: owner, body: which })
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

/** Sam texts the ward's number, and the bishop can answer there. */
async function threadWith(mobile = SAM, to: keyof typeof NUMBERS = 'executive_secretary') {
  await textIn(mobile, 'Hi', { to })
  const [thread] = await db.select().from(textThreads).where(eq(textThreads.mobile, mobile))
  return thread.id
}
const reply = (id: number) => call('POST', `/api/portal/messages/${id}`, { cookie: bishop, body: { body: 'See you then' } })
const list = (key = 'a') =>
  call('POST', '/api/portal/outreach', {
    cookie: bishop,
    body: { requestKey: `7d1c2f0e-3b8a-4c55-9a51-2f4f1f0f7a1${key}`, audience: 'All', body: 'Hello there', typeId: null, memberIds: [1, 2, 3, 4, 5, 6] },
  })
const goOn = (id: number) => call('POST', `/api/portal/outreach/${id}/continue`, { cookie: bishop })

describe('a pause', () => {
  const kinds: [string, () => PauseInput][] = [
    ['everything', () => ({ what: 'everything', paused: true })],
    ['a number', () => ({ what: 'number', group: 'executive_secretary', paused: true })],
    ['a ward', () => ({ what: 'ward', wardId: 1, paused: true })],
    ['a leader', () => ({ what: 'leader', wardId: 1, userId: bishopId, paused: true })],
  ]
  it.each(kinds)('of %s stops new texts and waiting ones, which go once it ends', async (_, which) => {
    const id = await threadWith()
    // Bird is busy, so this one waits.
    bird.next = [refuse(429, 'E01009', { 'Retry-After': '60' })]
    expect((await reply(id)).status).toBe(200)
    expect(bird.sent).toEqual([])

    await pause(which())
    const refused = await reply(id)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('paused')
    expect(((await (await call('GET', `/api/portal/messages/${id}`, { cookie: bishop })).json()) as { blocked: string }).blocked).toBe('paused')
    later(5 * 60_000)
    expect((await sendWaiting()).texts).toBe(0)
    expect(bird.sent).toEqual([])
    expect((await db.select().from(textMessages).where(eq(textMessages.direction, 'out'))).map((t) => t.status)).toEqual(['waiting'])

    await pause({ ...which(), paused: false } as PauseInput)
    expect((await sendWaiting()).texts).toBe(1)
    expect(bird.to(SAM)).toHaveLength(1)
    expect((await reply(id)).status).toBe(200)
    expect(bird.to(SAM)).toHaveLength(2)
  })

  it('leaves the other numbers and leaders alone', async () => {
    const id = await threadWith()
    await pause({ what: 'number', group: 'relief_society', paused: true })
    expect((await reply(id)).status).toBe(200)
    await addAccount('bishopric', { email: 'other@example.com' })
    await pause({ what: 'leader', wardId: 1, userId: bishopId, paused: true })
    const res = await call('POST', `/api/portal/messages/${id}`, { cookie: await signIn('other@example.com'), body: { body: 'Hi' } })
    expect(res.status).toBe(200)
  })

  it('keeps reminders, and drops the ones that are too late when it ends', async () => {
    await db.insert(appointmentTypes).values({ wardId: 1, slug: 'visit', name: 'Visit', minutes: 30 })
    const startsAt = new Date(Date.now() + 26 * HOUR)
    await db.insert(appointments).values({ wardId: 1, typeId: 1, name: 'Sam', phone: SAM, startsAt, endsAt: new Date(startsAt.getTime() + HOUR / 2), textsOk: true })
    await pause({ what: 'ward', wardId: 1, paused: true })
    // Booking during a pause still sets them.
    expect(await scheduleReminders(1)).toBe(2)
    later(3 * HOUR)
    await sendWaiting()
    expect(bird.sent).toEqual([])
    later(20 * HOUR)
    await pause({ what: 'ward', wardId: 1, paused: false })
    await sendWaiting()
    // The day-before one would be 21 hours late. The hour-before one still has time.
    expect(bird.sent).toEqual([])
    later(2.1 * HOUR)
    await sendWaiting()
    expect(bird.to(SAM)).toHaveLength(1)
  })

  it('stops a list partway, and it can go on afterward', async () => {
    const { id } = (await (await list()).json()) as { id: number }
    await pause({ what: 'leader', wardId: 1, userId: bishopId, paused: true })
    const held = await goOn(id)
    expect(held.status).toBe(409)
    expect(await held.text()).toContain('this leader')
    expect((await list('b')).status).toBe(409)
    // Someone else can't send it for them.
    await addAccount('bishopric', { email: 'other@example.com' })
    expect((await call('POST', `/api/portal/outreach/${id}/continue`, { cookie: await signIn('other@example.com') })).status).toBe(409)
    expect((await db.select().from(outreachRecipients)).every((r) => r.status === 'queued')).toBe(true)
    expect(bird.sent).toEqual([])
    await pause({ what: 'leader', wardId: 1, userId: bishopId, paused: false })
    expect(await (await goOn(id)).json()).toEqual({ waiting: 0, trouble: false })
    expect(bird.sent).toHaveLength(6)
  })

  it('covers codes, alerts and our own answers', async () => {
    await pause({ what: 'everything', paused: true })
    expect((await call('POST', '/api/texts/code', { body: { phone: '801-555-0177' } })).status).toBe(200)
    await textIn(SAM, 'SETTINGS')
    expect(bird.sent).toEqual([])
  })

  it('is only the site’s owner’s to change', async () => {
    const body = { what: 'everything', paused: true }
    expect((await call('PUT', '/api/portal/text-pauses', { cookie: bishop, body })).status).toBe(403)
    expect((await call('GET', '/api/portal/text-safety', { cookie: bishop })).status).toBe(403)
    expect((await call('PUT', '/api/portal/text-pauses', { cookie: owner, body: { what: 'leader', wardId: 2, userId: bishopId, paused: true } })).status).toBe(404)
  })
})

describe('the daily limits', () => {
  /** Texts someone already sent today. */
  const sentBefore = async (count: number, authorId: number | null) => {
    const threadId = await threadWith()
    await db.insert(textMessages).values(
      Array.from({ length: count }, () => ({ wardId: 1, threadId, direction: 'out' as const, body: 'x', kind: 'person' as const, status: 'sent' as const, authorId })),
    )
    return threadId
  }

  it('stop a leader, but not the site', async () => {
    const id = await sentBefore(DAY_LIMITS.leader - 1, bishopId)
    const tooMany = await list()
    expect(tooMany.status).toBe(409)
    expect(await tooMany.text()).toContain('1 is left')
    expect((await reply(id)).status).toBe(200)
    expect(await (await reply(id)).text()).toContain('none are left')
    const automatic = { ward: await ward(), mobile: SAM, body: 'Hi', kind: 'automatic' as const, category: 'appointments' as const, organization: null }
    expect(await sendText(automatic)).toBe('queued')
    later(25 * HOUR)
    expect((await reply(id)).status).toBe(200)
  })

  it('stop a ward', async () => {
    const id = await sentBefore(DAY_LIMITS.ward, null)
    expect(await (await reply(id)).text()).toContain('A ward can send 1,500')
  })

  it('keep the rest of a list for later', async () => {
    const { id } = (await (await list()).json()) as { id: number }
    await sentBefore(DAY_LIMITS.leader, bishopId)
    expect((await goOn(id)).status).toBe(409)
    expect((await db.select().from(outreachRecipients)).every((r) => r.status === 'queued')).toBe(true)
    later(25 * HOUR)
    expect(await (await goOn(id)).json()).toEqual({ waiting: 0, trouble: false })
  })
})

describe('spikes', () => {
  it('take both a number and a share', () => {
    const day = { sent: 100, phones: 100, failed: 0, stopped: 0 }
    expect(spikesIn(day)).toEqual([])
    expect(spikesIn({ ...day, failed: 9, stopped: 4 })).toEqual([])
    expect(spikesIn({ ...day, failed: 20, stopped: 5 })).toEqual(['failed', 'stopped'])
    expect(spikesIn({ ...day, sent: 1000, phones: 1000, failed: 20, stopped: 5 })).toEqual([])
  })

  it('are texted to the site’s owner once a day, without names', async () => {
    const at = new Date()
    for (const mobile of mobiles) {
      await sendText({ ward: await ward(), mobile, body: 'Hi', kind: 'automatic', category: null, organization: null, group: 'ward' })
    }
    // Four stop, and one leaves. A sixth moved to another ward, which isn't about our texts.
    await db.insert(textStops).values(mobiles.slice(0, 4).map((mobile) => ({ group: 'ward' as const, mobile, stopped: true, at })))
    await db.update(textSignups).set({ leftAt: at }).where(eq(textSignups.mobile, mobiles[4]))
    const moved = new Date(at.getTime() - 1000)
    await db.insert(wards).values({ slug: 'orchard-7th', texting: true, smsName: 'Orchard 7th' })
    await db.update(textSignups).set({ leftAt: moved }).where(eq(textSignups.mobile, mobiles[5]))
    await db.insert(textSignups).values({ wardId: 2, mobile: mobiles[5], agreedAt: moved })

    const [own] = (await json('GET /api/portal/text-safety', { cookie: owner })).wards
    expect(own).toMatchObject({ sent: 6, phones: 6, failed: 0, stopped: 5, spikes: ['stopped'] })
    bird.sent = []
    expect((await sendWaiting()).told).toBe(1)
    expect(bird.sent).toMatchObject([{ to: OWNER, from: NUMBERS.ward }])
    expect(bird.sent[0].text).toBe(`Many people stopped texts from Test. See: ${SITE}/provo-ysa-172/portal/text-safety`)
    expect(await checkForSpikes()).toBe(0)
    later(25 * HOUR)
    expect(await checkForSpikes()).toBe(0)
  })
})

describe('reporting a text', () => {
  const COOKIE = 'phone_session=sam'
  beforeEach(async () => {
    await db.insert(phoneSessions).values({ idHash: createHash('sha256').update('sam').digest('base64url'), mobile: SAM, expiresAt: new Date(Date.now() + 1000 * HOUR) })
  })
  const report = (body: object, cookie?: string) => call('POST', '/api/texts/report', { cookie, body })

  it('reaches the owner with the text and who sent it, and the member never sees the words listed', async () => {
    const id = await threadWith()
    await reply(id)
    const { me } = await json('GET /api/texts', { cookie: COOKIE })
    expect(me!.recent).toEqual([{ id: expect.any(Number), group: 'executive_secretary', at: expect.any(String) }])
    expect(JSON.stringify(me)).not.toContain('See you then')
    bird.sent = []
    expect((await report({ messageId: me!.recent[0].id, reason: 'unkind', note: 'It was rude' }, COOKIE)).status).toBe(200)
    await settled()
    expect(bird.sent).toMatchObject([{ to: OWNER, text: expect.stringMatching(/^Someone reported a text from Test\. See: /) }])

    const { reports } = await json('GET /api/portal/text-safety', { cookie: owner })
    expect(reports).toMatchObject([{ reason: 'unkind', note: 'It was rude', done: false, text: { body: expect.stringContaining('See you then') }, leader: { id: bishopId } }])
    expect(JSON.stringify(reports)).not.toContain('5550100')
    expect((await call('PUT', `/api/portal/text-reports/${reports[0].id}`, { cookie: owner, body: { done: true } })).status).toBe(200)
    expect((await json('GET /api/portal/text-safety', { cookie: owner })).reports[0].done).toBe(true)
    // Leaders can't tell that anyone reported them.
    expect((await call('PUT', `/api/portal/text-reports/${reports[0].id}`, { cookie: bishop, body: { done: false } })).status).toBe(403)
  })

  it('needs their own phone and their own text', async () => {
    expect((await report({ reason: 'other' })).status).toBe(401)
    const other = await threadWith(mobiles[1])
    await reply(other)
    const [text] = (await db.select().from(textMessages)).filter((t) => t.direction === 'out')
    expect((await report({ messageId: text.id, reason: 'other' }, COOKIE)).status).toBe(404)
    expect((await report({ reason: 'nonsense' }, COOKIE)).status).toBe(400)
    expect((await report({ reason: 'other' }, COOKIE)).status).toBe(200)
  })

  it('is kept for a year', async () => {
    await report({ reason: 'other' }, COOKIE)
    later(366 * 24 * HOUR)
    expect(await dailyJob()).toMatchObject({ reportsDeleted: 1, failed: [] })
    expect(await db.select().from(textReports)).toEqual([])
  })
})
