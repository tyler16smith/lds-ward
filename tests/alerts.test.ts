import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../server/db.ts'
import { sendWaiting } from '../server/queue.ts'
import { appointments, leaders, members, portalUsers, textMessages } from '../server/schema.ts'
import { isQuickAnswer } from '../shared/texting.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { bird, NUMBERS, refuse, SITE, startBird, textIn } from './bird.ts'
import { addAccount, call, json, leader, resetDatabase, signIn, signUpPhones } from './helpers.ts'

const SAM = '+18015550101'
const ANN = '+18015550102'
const BOB = '+18015550103'
const EQ_PHONE = '+18015550201'
const BISHOP_PHONE = '+18015550202'
const inbox = `${SITE}/${FIRST_WARD}/portal/messages`

beforeEach(async () => {
  await resetDatabase()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await startBird()
  await signUpPhones([SAM, ANN, BOB, EQ_PHONE])
  await db.insert(members).values([
    { wardId: 1, name: 'Sam Lee', phone: '801-555-0101', mobile: SAM, organization: 'elders_quorum' },
    { wardId: 1, name: 'Ann Poe', phone: '801-555-0102', mobile: ANN, organization: 'elders_quorum' },
    { wardId: 1, name: 'Bob Ray', phone: '801-555-0103', mobile: BOB, organization: 'elders_quorum' },
  ])
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const turnOn = (cookie: string, phone: string, backup = false) =>
  json('PUT /api/portal/my-alerts', { cookie, body: { phone, agreed: true, backup } })
/** A leader's text to someone, by way of a list. */
async function write(cookie: string, memberIds: number[], body = 'Moving day is Saturday.') {
  const { id } = await json('POST /api/portal/outreach', { cookie, body: { requestKey: crypto.randomUUID(), audience: 'Test', body, typeId: null, memberIds } })
  await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })
}
const alertsTo = bird.to
const toElders = { to: 'elders_quorum' } as const
const later = (minutes: number) =>
  db.execute(sql`UPDATE portal_users SET alerted_at = alerted_at - make_interval(mins => ${minutes}::int)`)

/** An Elders Quorum leader and a bishop with alerts on. The bishop is the bishopric's backup. */
async function setUp() {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date() })
  const bishop = (await leader('bishopric')).cookie
  const elders = (await leader('elders_quorum')).cookie
  await turnOn(bishop, BISHOP_PHONE, true)
  await turnOn(elders, EQ_PHONE)
  bird.sent = []
  // Lists only go out in the daytime.
  vi.setSystemTime(new Date(new Date().toISOString().slice(0, 10) + 'T18:00:00Z'))
  return { bishop, elders }
}
afterEach(() => void vi.useRealTimers())

describe('an alert', () => {
  it('goes to whoever wrote, with a name and a link but not the reply', async () => {
    const { elders } = await setUp()
    await write(elders, [1])
    expect(bird.sent[0].text).toMatch(/^Elders Quorum: Moving day.*\n\nPlease save this number as Test Ward Elders Quorum, /)
    bird.sent = []
    await textIn(SAM, 'I am sick, please pray for me', toElders)
    expect(bird.sent).toEqual([expect.objectContaining({ from: NUMBERS.elders_quorum, to: EQ_PHONE, text: `Sam replied to your text. Read and answer: ${inbox}?thread=1` })])
    // The inbox shows the conversation, not the alert.
    expect(await db.select().from(textMessages)).toHaveLength(2)
  })

  it('goes by the number they texted, whoever wrote to them last', async () => {
    const { bishop, elders } = await setUp()
    await write(bishop, [1])
    await write(elders, [1])
    await textIn(SAM, 'Something private', { to: 'ward' })
    expect(alertsTo(EQ_PHONE)).toEqual([])
    expect(alertsTo(BISHOP_PHONE)).toMatchObject([{ from: NUMBERS.executive_secretary, text: `Sam replied to your text. Read and answer: ${inbox}?thread=1` }])
    expect((await db.select().from(textMessages)).at(-1)).toMatchObject({ direction: 'in', organization: null })
  })

  it('goes to nobody else when a presidency’s sender has none and it has no backup', async () => {
    const { bishop, elders } = await setUp()
    await json('DELETE /api/portal/my-alerts', { cookie: elders })
    await write(elders, [1])
    bird.sent = []
    await textIn(SAM, 'I can help', toElders)
    expect(bird.sent).toEqual([])
    // Someone we've never texted is the bishopric's.
    await signUpPhones(['+18015550199'])
    await textIn('+18015550199', 'Who is this')
    expect(bird.sent).toMatchObject([{ to: BISHOP_PHONE, text: expect.stringContaining('(801) 555-0199 texted the ward') }])
    expect((await json('GET /api/portal/messages', { cookie: bishop })).threads).toHaveLength(2)
  })

  it('about an automatic text goes to the leader it’s with, and only while their account can open it', async () => {
    const { elders } = await setUp()
    const [park] = await db.insert(leaders).values({ wardId: 1, name: 'Elder Park', calling: 'President', organization: 'elders_quorum' }).returning()
    await db.update(portalUsers).set({ leaderId: park.id }).where(eq(portalUsers.role, 'elders_quorum'))
    const [visit] = await db.insert(appointments).values({ wardId: 1, leaderId: park.id, leaderName: park.name, startsAt: new Date(), endsAt: new Date(Date.now() + 1800000), name: 'Sam', phone: '801-555-0101' }).returning()
    await write(elders, [1])
    await db.update(textMessages).set({ authorId: null, recipientId: null, appointmentId: visit.id })
    bird.sent = []
    await textIn(SAM, 'Running late', toElders)
    expect(alertsTo(EQ_PHONE)).toHaveLength(1)

    await later(60)
    await call('POST', '/api/portal/messages/read', { cookie: elders, body: {} })
    await db.update(portalUsers).set({ role: 'relief_society' }).where(eq(portalUsers.role, 'elders_quorum'))
    await textIn(SAM, 'Almost there', toElders)
    expect(bird.sent).toHaveLength(1)
  })

  it('isn’t repeated until the conversation is opened, or sent twice for one text', async () => {
    const { elders } = await setUp()
    await write(elders, [1])
    bird.sent = []
    await Promise.all([1, 2].map(() => textIn(SAM, 'I can come', { ...toElders, id: 'sms_same' })))
    await later(60)
    await textIn(SAM, 'With my truck', toElders)
    expect(bird.sent).toHaveLength(1)
    await json('POST /api/portal/messages/read', { cookie: elders, body: {} })
    await textIn(SAM, 'What time', toElders)
    expect(bird.sent).toHaveLength(2)
  })

  it('comes once more, later, for everyone else who replies, unless they’ve been read by then', async () => {
    const { elders } = await setUp()
    await write(elders, [1, 2, 3])
    bird.sent = []
    const everyone = () => Promise.all([textIn(SAM, 'I can come', toElders), textIn(ANN, 'Me too', toElders), textIn(BOB, 'I have a truck', toElders)])
    await everyone()
    expect(bird.sent).toMatchObject([{ to: EQ_PHONE, text: expect.stringContaining('replied to your text') }])
    // Not yet.
    await sendWaiting()
    expect(bird.sent).toHaveLength(1)
    await later(31)
    await Promise.all([sendWaiting(), sendWaiting()])
    expect(bird.sent).toHaveLength(2)
    expect(bird.sent[1]).toMatchObject({ from: NUMBERS.elders_quorum, to: EQ_PHONE, text: `More people texted back. Read and answer: ${inbox}` })

    await json('POST /api/portal/messages/read', { cookie: elders, body: {} })
    await later(31)
    bird.sent = []
    await everyone()
    await json('POST /api/portal/messages/read', { cookie: elders, body: {} })
    await later(31)
    await sendWaiting()
    expect(bird.sent).toHaveLength(1)
    // And the next reply is told right away.
    await textIn(SAM, 'What time', toElders)
    expect(bird.sent).toHaveLength(2)
  })

  it('goes to whoever looks after the conversation, even one of the bishopric for a presidency', async () => {
    const { bishop, elders } = await setUp()
    await write(elders, [1])
    const { leaders } = await json('GET /api/portal/messages/1' as 'GET /api/portal/messages/:id', { cookie: bishop })
    const { id: userId } = leaders.find((l) => l.name === 'bishopric')!
    await json('PUT /api/portal/messages/1/assign' as 'PUT /api/portal/messages/:id/assign', { cookie: elders, body: { userId } })
    bird.sent = []
    await textIn(SAM, 'I can come', toElders)
    expect(alertsTo(BISHOP_PHONE)).toHaveLength(1)
    expect(alertsTo(EQ_PHONE)).toEqual([])
  })

  it('isn’t sent for a thanks, unless the leader asked something', async () => {
    const { elders } = await setUp()
    await write(elders, [1, 2])
    bird.sent = []
    await textIn(SAM, 'Thanks!', toElders)
    await textIn(SAM, '👍🏽', toElders)
    await textIn(ANN, 'STOP', toElders)
    await textIn(ANN, 'HELP', toElders)
    expect(bird.sent).toEqual([])
    expect((await json('GET /api/portal/messages', { cookie: elders })).threads.every((t) => t.unread)).toBe(true)
    await write(elders, [1], 'Can you help Saturday?')
    bird.sent = []
    await textIn(SAM, '👍', toElders)
    expect(alertsTo(EQ_PHONE)).toHaveLength(1)
  })
})

describe('a leader who answers the alert itself', () => {
  it('is told it went nowhere, and it stays out of the inbox', async () => {
    const { elders } = await setUp()
    await write(elders, [1])
    await textIn(SAM, 'What time', toElders)
    const before = await db.select().from(textMessages)
    bird.sent = []
    // Bird can send the same one twice.
    for (const eventId of ['one', 'one']) await textIn(EQ_PHONE, 'At 9', { ...toElders, eventId })
    expect(bird.sent).toMatchObject([
      { from: NUMBERS.elders_quorum, to: EQ_PHONE, text: `Your answer didn't go to anyone, because this number only sends you alerts. Answer here: ${inbox}` },
    ])
    await textIn(EQ_PHONE, 'ok', toElders)
    expect(bird.sent).toHaveLength(1)
    expect(await db.select().from(textMessages)).toEqual(before)
  })

  it('can still reply STOP, and is a member again once the ward texts them', async () => {
    const { bishop, elders } = await setUp()
    await db.insert(members).values({ wardId: 1, name: 'Eli Park', phone: '801-555-0201', mobile: EQ_PHONE })
    await write(elders, [1])
    await textIn(SAM, 'What time', toElders)
    await later(60)
    await write(bishop, [4])
    // The bishopric's list came from the Ward number, and it never sent them an alert.
    await textIn(EQ_PHONE, 'I can come Sunday', { to: 'ward' })
    expect((await db.select().from(textMessages)).at(-1)!.body).toBe('I can come Sunday')

    await textIn(EQ_PHONE, 'STOP', toElders)
    expect(await json('GET /api/portal/my-alerts', { cookie: elders })).toMatchObject({ on: true, stopped: true })
    await json('POST /api/portal/messages/read', { cookie: elders, body: {} })
    bird.sent = []
    await textIn(SAM, 'Hello again', toElders)
    expect(alertsTo(EQ_PHONE)).toEqual([])
  })
})

describe('turning alerts on', () => {
  it('checks the number with a text, and saves nothing if that fails', async () => {
    const { cookie } = await leader('secretary')
    const save = (body: object) => call('PUT', '/api/portal/my-alerts', { cookie, body })
    expect((await save({ phone: '555-0100', agreed: true, backup: false })).status).toBe(400)
    expect((await save({ phone: '801-555-0202', agreed: false, backup: false })).status).toBe(400)
    bird.next = [refuse(422, 'E12087')]
    expect((await save({ phone: '801-555-0202', agreed: true, backup: false })).status).toBe(503)
    expect(await json('GET /api/portal/my-alerts', { cookie })).toMatchObject({ on: false, mobile: null })
    await save({ phone: '801-555-0202', agreed: true, backup: false })
    // Changing something else doesn't text them again.
    await save({ phone: '(801) 555-0202', agreed: true, backup: true })
    expect(bird.sent).toMatchObject([{ to: BISHOP_PHONE, text: expect.stringContaining('Please save this number as Test Ward Executive Secretary') }])
    expect(await json('GET /api/portal/my-alerts', { cookie })).toMatchObject({ on: true, mobile: BISHOP_PHONE, backup: true })
  })

  it('gives each group one backup, and doesn’t show anyone’s number to other leaders', async () => {
    const { bishop, elders } = await setUp()
    await addAccount('secretary')
    const secretary = await signIn('secretary@example.com')
    await turnOn(elders, EQ_PHONE, true)
    expect(await json('GET /api/portal/my-alerts', { cookie: secretary })).toMatchObject({ backup: false, otherBackup: 'bishopric' })
    await turnOn(secretary, '801-555-0203', true)
    expect(await json('GET /api/portal/my-alerts', { cookie: bishop })).toMatchObject({ on: true, backup: false, otherBackup: 'secretary' })
    expect(await json('GET /api/portal/my-alerts', { cookie: elders })).toMatchObject({ backup: true, otherBackup: null })
    expect(JSON.stringify(await json('GET /api/portal/accounts', { cookie: bishop }))).not.toMatch(/555020|alert/i)
  })
})

it('knows which replies need no answer', () => {
  const quick = ['Thanks', 'thank you!!', 'Ok, thanks bishop', 'Got it.', 'done', 'You’re welcome', '👍', '❤️', '🙏🏼 thank you', 'Liked “See you Sunday”', 'Loved "Hi"', '👍 to “See you Sunday”', 'Reacted ❤️ to “Hi”']
  const real = ['', 'Yes', 'no', 'Thanks, but I can’t', 'ok what time', 'thanks?', '👎', '😢', 'Bishop', 'Disliked “See you Sunday”', 'Questioned “Hi”', '👎 to “Hi”', 'I liked “Emma”']
  expect(quick.filter((body) => !isQuickAnswer(body, 'See you Sunday.'))).toEqual([])
  expect(real.filter((body) => isQuickAnswer(body, null))).toEqual([])
  expect(isQuickAnswer('Done', 'Did you move the chairs?')).toBe(false)
  // A question mark inside a link isn't a question.
  expect(isQuickAnswer('Done', 'Book here: https://ward.example/appt?type=x')).toBe(true)
})
