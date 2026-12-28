import { eq, sql } from 'drizzle-orm'
import webhooks from 'twilio/lib/webhooks/webhooks.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { appointments, leaders, members, portalUsers, textMessages } from '../server/schema.ts'
import { isQuickAnswer } from '../shared/texting.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { addAccount, call, json, leader, resetDatabase, signIn } from './helpers.ts'

const SITE = 'https://ward.example'
const SAM = '+18015550101'
const ANN = '+18015550102'
const BOB = '+18015550103'
const EQ_PHONE = '+18015550201'
const BISHOP_PHONE = '+18015550202'
const inbox = `${SITE}/${FIRST_WARD}/portal/messages`

let sent: Record<string, string>[] = []
let cancelled: string[] = []
let refuse = false
beforeEach(async () => {
  await resetDatabase()
  ;[sent, cancelled, refuse] = [[], [], false]
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const form = Object.fromEntries(new URLSearchParams(String(init.body ?? '')))
    if (form.Status === 'canceled') cancelled.push(/Messages\/(\w+)\.json/.exec(url)![1])
    else if (refuse) return Response.json({ code: 21614 }, { status: 400 })
    else sent.push(form)
    return Response.json({ sid: `SM${sent.length}`, status: form.SendAt ? 'scheduled' : 'accepted' }, { status: 201 })
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const env = { VERCEL_ENV: 'production', APP_URL: SITE, TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'token', TWILIO_MESSAGING_SERVICE_SID: 'MG1' }
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
  await db.insert(members).values([
    { wardId: 1, name: 'Sam Lee', phone: '801-555-0101', mobile: SAM, organization: 'elders_quorum', textConsentAt: new Date() },
    { wardId: 1, name: 'Ann Poe', phone: '801-555-0102', mobile: ANN, organization: 'elders_quorum', textConsentAt: new Date() },
    { wardId: 1, name: 'Bob Ray', phone: '801-555-0103', mobile: BOB, organization: 'elders_quorum', textConsentAt: new Date() },
  ])
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

let sids = 0
async function textIn(From: string, Body: string, extra: Record<string, string> = {}) {
  const path = '/api/twilio/inbound'
  const params: Record<string, string> = { AccountSid: 'AC1', MessageSid: `IN${++sids}`, From, To: '+18015559999', Body, NumMedia: '0', ...extra }
  const signature = webhooks.getExpectedTwilioSignature('token', SITE + path, params)
  const res = await app.request(SITE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Twilio-Signature': signature },
    body: new URLSearchParams(params).toString(),
  })
  expect(res.status).toBe(200)
  return res.text()
}

const turnOn = (cookie: string, phone: string, backup = false) =>
  json('PUT /api/portal/my-alerts', { cookie, body: { phone, agreed: true, backup } })
/** A leader's text to someone, by way of a list. */
async function write(cookie: string, memberIds: number[], body = 'Moving day is Saturday.') {
  const { id } = await json('POST /api/portal/outreach', { cookie, body: { requestKey: crypto.randomUUID(), audience: 'Test', body, typeId: null, memberIds } })
  await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })
}
const alertsTo = (mobile: string) => sent.filter((s) => s.To === mobile)
const later = (minutes: number) =>
  db.execute(sql`UPDATE portal_users SET alerted_at = alerted_at - make_interval(mins => ${minutes}::int)`)

/** An Elders Quorum leader and a bishop with alerts on. The bishop is the bishopric's backup. */
async function setUp() {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date() })
  const bishop = (await leader('bishopric')).cookie
  const elders = (await leader('elders_quorum')).cookie
  await turnOn(bishop, BISHOP_PHONE, true)
  await turnOn(elders, EQ_PHONE)
  sent = []
  // Lists only go out in the daytime.
  vi.setSystemTime(new Date(new Date().toISOString().slice(0, 10) + 'T18:00:00Z'))
  return { bishop, elders }
}
afterEach(() => void vi.useRealTimers())

describe('an alert', () => {
  it('goes to whoever wrote, with a name and a link but not the reply', async () => {
    const { elders } = await setUp()
    await write(elders, [1])
    expect(sent[0].Body).toMatch(/^Elders Quorum: Moving day.*\n\nPlease save this number as Test Ward, /)
    sent = []
    await textIn(SAM, 'I am sick, please pray for me')
    expect(sent).toEqual([expect.objectContaining({ To: EQ_PHONE, Body: `Sam replied to your text. Read and answer: ${inbox}?thread=1` })])
    // The inbox shows the conversation, not the alert.
    expect(await db.select().from(textMessages)).toHaveLength(2)
  })

  it('goes to the bishopric’s backup when nobody can tell who a reply is for', async () => {
    const { bishop, elders } = await setUp()
    await write(bishop, [1])
    await write(elders, [1])
    await textIn(SAM, 'Something private')
    expect(alertsTo(EQ_PHONE)).toEqual([])
    expect(alertsTo(BISHOP_PHONE)).toMatchObject([{ Body: `Sam texted the ward. Read and answer: ${inbox}?thread=1` }])
    expect((await db.select().from(textMessages)).at(-1)).toMatchObject({ direction: 'in', organization: null })
  })

  it('goes to nobody else when a presidency’s sender has none and it has no backup', async () => {
    const { bishop, elders } = await setUp()
    await json('DELETE /api/portal/my-alerts', { cookie: elders })
    await write(elders, [1])
    sent = []
    await textIn(SAM, 'I can help')
    expect(sent).toEqual([])
    // Someone we've never texted is the bishopric's.
    await textIn('+18015550199', 'Who is this')
    expect(sent).toMatchObject([{ To: BISHOP_PHONE, Body: expect.stringContaining('(801) 555-0199 texted the ward') }])
    expect((await json('GET /api/portal/messages', { cookie: bishop })).threads).toHaveLength(2)
  })

  it('about an automatic text goes to the leader it’s with, and only while their account can open it', async () => {
    const { elders } = await setUp()
    const [park] = await db.insert(leaders).values({ wardId: 1, name: 'Elder Park', calling: 'President', organization: 'elders_quorum' }).returning()
    await db.update(portalUsers).set({ leaderId: park.id }).where(eq(portalUsers.role, 'elders_quorum'))
    const [visit] = await db.insert(appointments).values({ wardId: 1, leaderId: park.id, leaderName: park.name, startsAt: new Date(), endsAt: new Date(Date.now() + 1800000), name: 'Sam', phone: '801-555-0101' }).returning()
    await write(elders, [1])
    await db.update(textMessages).set({ authorId: null, recipientId: null, appointmentId: visit.id })
    sent = []
    await textIn(SAM, 'Running late')
    expect(alertsTo(EQ_PHONE)).toHaveLength(1)

    await later(60)
    await call('POST', '/api/portal/messages/read', { cookie: elders })
    await db.update(portalUsers).set({ role: 'relief_society' }).where(eq(portalUsers.role, 'elders_quorum'))
    await textIn(SAM, 'Almost there')
    expect(sent).toHaveLength(1)
  })

  it('isn’t repeated until the conversation is opened, or sent twice for one text', async () => {
    const { elders } = await setUp()
    await write(elders, [1])
    sent = []
    await Promise.all([1, 2].map(() => textIn(SAM, 'I can come', { MessageSid: 'IN-same' })))
    await later(60)
    await textIn(SAM, 'With my truck')
    expect(sent).toHaveLength(1)
    await json('POST /api/portal/messages/read', { cookie: elders })
    await textIn(SAM, 'What time')
    expect(sent).toHaveLength(2)
  })

  it('comes once more, later, for everyone else who replies, unless they’ve been read by then', async () => {
    const { elders } = await setUp()
    await write(elders, [1, 2, 3])
    sent = []
    await Promise.all([textIn(SAM, 'I can come'), textIn(ANN, 'Me too'), textIn(BOB, 'I have a truck')])
    expect(sent).toHaveLength(2)
    const [now, rest] = [sent.find((s) => !s.SendAt)!, sent.find((s) => s.SendAt)!]
    expect(now.Body).toContain('replied to your text')
    expect(rest).toMatchObject({ To: EQ_PHONE, ScheduleType: 'fixed', Body: `More people texted back. Read and answer: ${inbox}` })

    expect(cancelled).toEqual([])
    await json('POST /api/portal/messages/read', { cookie: elders })
    expect(cancelled).toHaveLength(1)
    // And the next reply is told right away.
    await textIn(SAM, 'What time')
    expect(sent.at(-1)!.SendAt).toBeUndefined()
    expect(sent).toHaveLength(3)
  })

  it('isn’t sent for a thanks, unless the leader asked something', async () => {
    const { elders } = await setUp()
    await write(elders, [1, 2])
    sent = []
    await textIn(SAM, 'Thanks!')
    await textIn(SAM, '👍🏽')
    await textIn(ANN, 'STOP')
    expect(sent).toEqual([])
    expect((await json('GET /api/portal/messages', { cookie: elders })).threads.every((t) => t.unread)).toBe(true)
    await write(elders, [1], 'Can you help Saturday?')
    sent = []
    await textIn(SAM, '👍')
    expect(alertsTo(EQ_PHONE)).toHaveLength(1)
  })
})

describe('a leader who answers the alert itself', () => {
  it('is told it went nowhere, and it stays out of the inbox', async () => {
    const { elders } = await setUp()
    await write(elders, [1])
    await textIn(SAM, 'What time')
    const before = await db.select().from(textMessages)
    expect(await textIn(EQ_PHONE, 'At 9')).toContain(`<Message>Your answer didn't go to anyone, because this number only sends you alerts. Answer here: ${inbox}</Message>`)
    expect(await textIn(EQ_PHONE, 'ok')).toContain('<Response></Response>')
    expect(await db.select().from(textMessages)).toEqual(before)
  })

  it('can still reply STOP, and is a member again once the ward texts them', async () => {
    const { bishop, elders } = await setUp()
    await db.insert(members).values({ wardId: 1, name: 'Eli Park', phone: '801-555-0201', mobile: EQ_PHONE, textConsentAt: new Date() })
    await write(elders, [1])
    await textIn(SAM, 'What time')
    await later(60)
    await write(bishop, [4])
    expect(await textIn(EQ_PHONE, 'I can come Sunday')).toContain('<Response></Response>')
    expect((await db.select().from(textMessages)).at(-1)!.body).toBe('I can come Sunday')

    await textIn(EQ_PHONE, 'STOP')
    expect(await json('GET /api/portal/my-alerts', { cookie: elders })).toMatchObject({ on: true, stopped: true })
    await json('POST /api/portal/messages/read', { cookie: elders })
    sent = []
    await textIn(SAM, 'Hello again')
    expect(alertsTo(EQ_PHONE)).toEqual([])
  })
})

describe('turning alerts on', () => {
  it('checks the number with a text, and saves nothing if that fails', async () => {
    const { cookie } = await leader('secretary')
    const save = (body: object) => call('PUT', '/api/portal/my-alerts', { cookie, body })
    expect((await save({ phone: '555-0100', agreed: true, backup: false })).status).toBe(400)
    expect((await save({ phone: '801-555-0202', agreed: false, backup: false })).status).toBe(400)
    refuse = true
    expect((await save({ phone: '801-555-0202', agreed: true, backup: false })).status).toBe(503)
    expect(await json('GET /api/portal/my-alerts', { cookie })).toMatchObject({ on: false, mobile: null })
    refuse = false
    await save({ phone: '801-555-0202', agreed: true, backup: false })
    // Changing something else doesn't text them again.
    await save({ phone: '(801) 555-0202', agreed: true, backup: true })
    expect(sent).toMatchObject([{ To: BISHOP_PHONE, Body: expect.stringContaining('Please save this number as Test Ward') }])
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
