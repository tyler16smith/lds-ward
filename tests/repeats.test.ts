import { asc, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import {
  appointments,
  appointmentTypeLeaders,
  appointmentTypes,
  heGroupMembers,
  heGroups,
  leaderHours,
  leaders,
  members,
  outreach,
  outreachRecipients,
  outreachRepeats,
  textOptOuts,
} from '../server/schema.ts'
import { nextRepeat } from '../shared/outreach.ts'
import { addDays, addMonths, wardInstant } from '../shared/time.ts'
import { call, json, leader, resetDatabase, signIn } from './helpers.ts'

const START = '2027-01-15'
const NEXT = '2027-04-15'
const numberOf = (i: number) => `+1801555${1000 + i}`

let sent: Record<string, string>[] = []
let twilioIsDown = false
beforeEach(async () => {
  await resetDatabase()
  sent = []
  twilioIsDown = false
  vi.useFakeTimers({ toFake: ['Date'], now: wardInstant(START, '12:00') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      if (twilioIsDown) throw new Error('offline')
      sent.push(Object.fromEntries(new URLSearchParams(String(init.body ?? ''))))
      return new Response(JSON.stringify({ sid: `SM${randomUUID()}`, status: 'accepted' }), { status: 201 })
    }),
  )
  for (const [name, value] of Object.entries({
    VERCEL_ENV: 'production',
    APP_URL: 'https://ward.example',
    TWILIO_ACCOUNT_SID: 'AC1',
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_MESSAGING_SERVICE_SID: 'MG1',
    CRON_SECRET: 'a-long-enough-secret',
  })) {
    vi.stubEnv(name, value)
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const person = (i: number, extra: Partial<typeof members.$inferInsert> = {}) => ({
  wardId: 1,
  name: `Person${i} Test`,
  phone: numberOf(i),
  mobile: numberOf(i),
  textConsentAt: new Date(),
  ...extra,
})
const everyone = { months: 3, audience: 'Everyone', who: 'all', changed: [], notBooked: null, withinDays: 0 }

/** Months pass in these tests, so the first sign-in runs out. */
const signInAgain = () => signIn('secretary@example.com')

/** Three members with ids 1 to 3, and a leader who repeats a list. */
async function setUp() {
  const { cookie } = await leader('secretary')
  await db.insert(members).values([1, 2, 3].map((i) => person(i)))
  await db.insert(leaders).values({ wardId: 1, name: 'Bishop Lee', calling: 'Bishop', takesAppointments: true, breakMinutes: 0 })
  await db.insert(appointmentTypes).values({ wardId: 1, slug: 'tithing', name: 'Tithing', minutes: 30 })
  await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: 1, leaderId: 1 })
  const addHours = () =>
    db.insert(leaderHours).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ wardId: 1, leaderId: 1, weekday, starts: '13:00', ends: '18:00' })))
  const save = (repeat: object = {}, extra: object = {}) =>
    call('POST', '/api/portal/outreach', {
      cookie,
      body: {
        requestKey: randomUUID(), audience: 'Everyone', body: 'Hello', typeId: null, memberIds: [1, 2, 3],
        repeat: { ...everyone, ...repeat }, ...extra,
      },
    })
  const repeats = async (as = cookie) => (await json('GET /api/portal/outreach', { cookie: as })).repeats
  return { cookie, addHours, save, repeats }
}

const goTo = (date: string, clock = '12:00') => vi.setSystemTime(wardInstant(date, clock))
const run = async () => {
  const res = await app.request('/api/cron/lists', { headers: { Authorization: 'Bearer a-long-enough-secret' } })
  return { status: res.status, ...((await res.json()) as { handled: number; postponed: number; failed: number; unfinished: number }) }
}
const texted = () => sent.map((s) => s.To).sort()
const nextOn = async () => (await db.select().from(outreachRepeats))[0]?.nextOn
const withLink = { body: 'Book: {booking link}', typeId: 1 }

describe('dates', () => {
  it('keep the day of the month, where the month has one', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29')
    expect(addMonths('2027-12-15', 1)).toBe('2028-01-15')
    expect(nextRepeat('2027-01-31', 1, '2027-02-28')).toBe('2027-03-31')
    expect(nextRepeat('2027-01-15', 3, '2027-01-15')).toBe('2027-04-15')
    expect(nextRepeat('2027-01-15', 3, '2027-12-01')).toBe('2028-01-15')
  })
})

describe('a list that repeats', () => {
  it('is saved once with its list, and sends nothing before its date', async () => {
    const { save, repeats } = await setUp()
    const requestKey = randomUUID()
    for (let i = 0; i < 3; i++) expect((await save({}, { requestKey })).status).toBe(200)
    expect(await repeats()).toEqual([
      { id: 1, body: 'Hello', audience: 'Everyone', months: 3, nextOn: NEXT, afterNext: '2027-07-15', typeName: null, typeSlug: null, authorName: 'secretary', people: 3 },
    ])
    goTo('2027-04-14')
    expect(await run()).toMatchObject({ status: 200, handled: 0 })
    // The first list waits for the page that sent it, never the job.
    expect(sent).toEqual([])
  })

  it('makes no repeat unless asked, and refuses one that makes no sense', async () => {
    const { save } = await setUp()
    expect((await save({}, { repeat: null })).status).toBe(200)
    expect((await save({ months: 2 })).status).toBe(400)
    expect((await save({ who: 'group:x' })).status).toBe(400)
    expect((await save({ notBooked: 99 })).status).toBe(404)
    expect(await db.select().from(outreachRepeats)).toEqual([])
  })

  it('goes out on its date to whoever is in the ward then, once', async () => {
    const { save } = await setUp()
    await save()
    await db.delete(members).where(eq(members.id, 1))
    await db.insert(textOptOuts).values({ wardId: 1, mobile: numberOf(2) })
    await db.insert(members).values([person(4), person(5, { textConsentAt: null })])
    goTo(NEXT)
    await Promise.all([run(), run()])
    await run()
    expect(texted()).toEqual([numberOf(3), numberOf(4)])
    expect(await nextOn()).toBe('2027-07-15')
    const { lists } = await json('GET /api/portal/outreach', { cookie: await signInAgain() })
    expect(lists.map((l) => [l.automatic, l.people, l.waiting])).toEqual([[true, 2, 0], [false, 2, 2]])
    goTo('2027-07-15')
    await run()
    expect(sent).toHaveLength(4)
  })

  it('sends a long list in one go', async () => {
    const { save } = await setUp()
    await db.insert(members).values(Array.from({ length: 50 }, (_, i) => person(i + 10)))
    await save()
    goTo(NEXT)
    expect(await run()).toMatchObject({ status: 200, unfinished: 0 })
    expect(new Set(texted()).size).toBe(53)
    expect(sent).toHaveLength(53)
  })

  it('follows a presidency, a group, picked names and people left out', async () => {
    const { save, repeats } = await setUp()
    await db.update(members).set({ organization: 'elders_quorum' }).where(eq(members.id, 1))
    await db.insert(heGroups).values({ wardId: 1, name: 'Group 1', semester: 'Winter 2027' })
    await db.insert(heGroupMembers).values({ wardId: 1, groupId: 1, name: 'person2 test' })
    await save({ who: 'elders_quorum' })
    await save({ who: 'group:1' })
    await save({ who: 'picked', changed: [3] })
    await save({ who: 'all', changed: [3] })
    await db.insert(members).values(person(4, { organization: 'elders_quorum' }))
    expect((await repeats()).map((r) => r.people)).toEqual([2, 1, 1, 3])
    goTo(NEXT)
    await run()
    const rows = await db.select().from(outreachRecipients).innerJoin(outreach, eq(outreach.id, outreachRecipients.outreachId)).orderBy(asc(outreach.id), asc(outreachRecipients.memberId))
    const made = rows.filter((r) => r.outreach.repeatId !== null)
    expect([1, 2, 3, 4].map((id) => made.filter((r) => r.outreach.repeatId === id).map((r) => r.outreach_recipients.memberId))).toEqual([
      [1, 4], [2], [3], [1, 2, 4],
    ])
  })

  it('leaves out people who booked lately or have one coming up', async () => {
    const { save, addHours } = await setUp()
    await addHours()
    const booked = (memberId: number, date: string) => ({
      wardId: 1, typeId: 1, leaderId: 1, leaderName: 'Bishop Lee', memberId, name: 'x', phone: numberOf(memberId),
      startsAt: wardInstant(date, '13:00'), endsAt: wardInstant(date, '13:30'),
    })
    await db.insert(appointments).values([booked(1, '2027-04-01'), booked(2, '2027-04-20'), booked(3, '2027-01-20')])
    await save({ months: 3, notBooked: 1, withinDays: 60 }, withLink)
    await save({ months: 3 }, withLink)
    goTo(NEXT)
    await run()
    // Only the third for the first list, and everyone but the second for the other.
    expect(texted()).toEqual([numberOf(1), numberOf(3), numberOf(3)])
  })

  it('waits for open times, and gives up on a date after two weeks', async () => {
    const { save, addHours } = await setUp()
    await save({ months: 1 }, withLink)
    goTo('2027-02-15')
    expect(await run()).toMatchObject({ handled: 0, postponed: 1 })
    expect(await nextOn()).toBe('2027-02-15')
    goTo('2027-03-02')
    await addHours()
    await run()
    expect(sent).toEqual([])
    expect(await nextOn()).toBe('2027-03-15')
    goTo('2027-03-15')
    await run()
    expect(sent).toHaveLength(3)
    expect(sent[0].Body).toMatch(/\/b\/\w+/)
  })

  it('tries again the next day when Twilio is down, but not anyone who may have got one', async () => {
    const { save } = await setUp()
    await db.insert(members).values(Array.from({ length: 9 }, (_, i) => person(i + 10)))
    await save()
    goTo(NEXT)
    twilioIsDown = true
    expect(await run()).toMatchObject({ status: 500, unfinished: 1 })
    twilioIsDown = false
    goTo(addDays(NEXT, 1))
    expect(await run()).toMatchObject({ status: 200, unfinished: 0 })
    expect(sent).toHaveLength(12 - 5)
  })

  it('sends nothing outside its hours or while texting is off', async () => {
    const { save } = await setUp()
    await save()
    goTo(NEXT, '08:59')
    await run()
    goTo(NEXT)
    vi.stubEnv('TWILIO_AUTH_TOKEN', '')
    await run()
    expect(sent).toEqual([])
    expect(await nextOn()).toBe(NEXT)
  })

  it('can be skipped once however often it’s pressed', async () => {
    const { cookie, save } = await setUp()
    await save()
    const skip = () => call('POST', '/api/portal/outreach/repeats/1/skip', { cookie, body: { nextOn: NEXT } })
    expect((await skip()).status).toBe(200)
    expect((await skip()).status).toBe(409)
    expect(await nextOn()).toBe('2027-07-15')
    goTo(NEXT)
    await run()
    expect(sent).toEqual([])
  })

  it('stops for good, and keeps the lists it sent', async () => {
    const { save, repeats } = await setUp()
    await save()
    goTo(NEXT)
    await run()
    const cookie = await signInAgain()
    expect((await call('DELETE', '/api/portal/outreach/repeats/1', { cookie })).status).toBe(200)
    expect(await repeats(cookie)).toEqual([])
    expect(await db.select().from(outreach)).toHaveLength(2)
    goTo('2027-07-15')
    await run()
    expect(sent).toHaveLength(3)
  })

  it('moves on when nobody fits', async () => {
    const { save, repeats } = await setUp()
    await save({ who: 'group:7' })
    expect((await repeats())[0].people).toBe(0)
    goTo(NEXT)
    await run()
    expect(await db.select().from(outreach)).toHaveLength(1)
    expect(await nextOn()).toBe('2027-07-15')
  })

  it('runs only with the secret', async () => {
    expect((await app.request('/api/cron/lists')).status).toBe(401)
  })
})
