import { asc, eq, sql } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import webhooks from 'twilio/lib/webhooks/webhooks.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import {
  appointments,
  appointmentTypeLeaders,
  appointmentTypes,
  heGroupMembers,
  heGroups,
  leaderDateChanges,
  leaderHours,
  leaders,
  members,
  outreach,
  outreachRepeats,
  portalUsers,
  textMessages,
} from '../server/schema.ts'
import { addDays, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { addAccount, call, json, leader, resetDatabase, signIn } from './helpers.ts'

const SITE = 'https://ward.example'
const DAY = addDays(wardToday(), 7)
const at = (clock: string) => wardInstant(DAY, clock)
const SAM = '+18015550101'
const ANN = '+18015550102'

let sids = 0
beforeEach(async () => {
  await resetDatabase()
  vi.useFakeTimers({ toFake: ['Date'], now: wardInstant(wardToday(), '12:00') })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const scheduled = String(init.body ?? '').includes('SendAt')
      return new Response(JSON.stringify({ sid: `SM${++sids}`, status: scheduled ? 'scheduled' : 'accepted' }), { status: 201 })
    }),
  )
  for (const [name, value] of Object.entries({
    VERCEL_ENV: 'production',
    APP_URL: SITE,
    TWILIO_ACCOUNT_SID: 'AC1',
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_MESSAGING_SERVICE_SID: 'MG1',
  })) {
    vi.stubEnv(name, value)
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function textIn(From: string, Body: string) {
  const path = '/api/twilio/inbound'
  const params = { AccountSid: 'AC1', MessageSid: `IN${++sids}`, From, To: '+18015559999', Body, NumMedia: '0' }
  const res = await app.request(SITE + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-Twilio-Signature': webhooks.getExpectedTwilioSignature('token', SITE + path, params),
    },
    body: new URLSearchParams(params).toString(),
  })
  expect(res.status).toBe(200)
}

/** A bishop and two presidencies, each with a leader, a type, hours, a date change and a booking. Ids go 1, 2, 3. */
async function setUp() {
  await db.insert(leaders).values([
    { wardId: 1, name: 'Bishop Lee', calling: 'Bishop', takesAppointments: true },
    { wardId: 1, name: 'Elder Park', calling: 'Elders Quorum President', takesAppointments: true, organization: 'elders_quorum' },
    { wardId: 1, name: 'Sister Cole', calling: 'Relief Society President', takesAppointments: true, organization: 'relief_society' },
  ])
  await db.insert(appointmentTypes).values([
    { wardId: 1, slug: 'recommend', name: 'Temple Recommend', minutes: 30 },
    { wardId: 1, slug: 'eq', name: 'Elders Quorum ministering', minutes: 30 },
    { wardId: 1, slug: 'rs', name: 'Relief Society ministering', minutes: 30 },
  ])
  await db.insert(members).values([
    { wardId: 1, name: 'Sam Lee', phone: '801-555-0101', mobile: SAM, email: 'sam@example.com', organization: 'elders_quorum', gender: 'man', textConsentAt: new Date() },
    { wardId: 1, name: 'Ann Poe', phone: '801-555-0102', mobile: ANN, organization: 'relief_society', gender: 'woman', textConsentAt: new Date() },
  ])
  for (const id of [1, 2, 3]) {
    await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: id, leaderId: id })
    await db.insert(leaderHours).values({ wardId: 1, leaderId: id, weekday: weekday(DAY), starts: '13:00', ends: '18:00' })
    await db.insert(leaderDateChanges).values({ wardId: 1, leaderId: id, date: addDays(DAY, 1), kind: 'closed' })
    await db.insert(appointments).values({ wardId: 1,
      typeId: id, leaderId: id, leaderName: `Leader ${id}`, startsAt: at('13:00'), endsAt: at('13:30'),
      name: `Visitor ${id}`, phone: `801-555-020${id}`, notes: `Secret ${id}`, manageToken: `token-${id}`,
    })
  }
  const [bishop, eq, rs] = [
    (await leader('bishopric')).cookie,
    (await leader('elders_quorum')).cookie,
    (await leader('relief_society')).cookie,
  ]
  /** Sends a list and gives back its id. */
  const list = async (cookie: string, memberIds: number[], typeId: number | null) => {
    const body = { requestKey: randomUUID(), audience: 'Test', body: typeId ? 'Book: {booking link}' : 'Hello there', typeId, memberIds }
    const { id } = await json('POST /api/portal/outreach', { cookie, body })
    await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })
    return id
  }
  return { bishop, eq, rs, list }
}

/** Everything said so far was a week ago, so what's said next isn't confused with it. */
const aWeekLater = () => db.execute(sql`UPDATE text_messages SET created_at = created_at - interval '7 days'`)

const threads = async (cookie: string) => (await json('GET /api/portal/messages', { cookie })).threads
const bodies = async (cookie: string, id: number) => {
  const res = await call('GET', `/api/portal/messages/${id}`, { cookie })
  return res.ok ? ((await res.json()) as { messages: { body: string }[] }).messages.map((m) => m.body) : res.status
}

describe('a presidency’s appointments and schedules', () => {
  it('are only its own', async () => {
    const { bishop, eq: elders } = await setUp()
    const seen = await json('GET /api/portal/appointments', { cookie: elders })
    expect(seen.bookings.map((b) => b.name)).toEqual(['Visitor 2'])
    expect(seen.leaders.map((l) => l.name)).toEqual(['Elder Park'])
    expect(seen.types.map((t) => t.slug)).toEqual(['eq'])
    const schedules = await json('GET /api/portal/schedules', { cookie: elders })
    expect(schedules.leaders.map((l) => l.name)).toEqual(['Elder Park'])
    expect(schedules.types.map((t) => t.slug)).toEqual(['eq'])
    expect(JSON.stringify([seen, schedules])).not.toMatch(/Bishop|Cole|Visitor [13]|recommend/i)
    expect((await json('GET /api/portal/appointments', { cookie: bishop })).bookings).toHaveLength(3)
  })

  it('hide notes, because members are told only the bishopric reads them', async () => {
    const { eq: elders } = await setUp()
    const [booking] = (await json('GET /api/portal/appointments', { cookie: elders })).bookings
    expect(booking).toMatchObject({ notes: null, hasNotes: true })
  })

  // Every route with an id, tried with the bishop's record (1) and the Relief Society's (3).
  it('refuse every change to someone else’s', async () => {
    const { bishop, eq: elders, rs, list } = await setUp()
    // Lists and conversations 1, 2 and 3 belong to the bishop, elders and sisters too.
    await db.insert(members).values({ wardId: 1, name: 'Third Person', mobile: '+18015550103', phone: '801-555-0103', textConsentAt: new Date() })
    await list(bishop, [3], null)
    await list(elders, [1], null)
    await list(rs, [2], null)
    const repeat = { wardId: 1, body: 'Hi', audience: 'x', rule: { who: 'all', changed: [], notBooked: null, withinDays: 0 }, months: 3, startsOn: DAY, nextOn: DAY }
    await db.insert(outreachRepeats).values([repeat, { ...repeat, organization: 'elders_quorum' }, { ...repeat, organization: 'relief_society' }])
    expect((await json('GET /api/portal/outreach', { cookie: elders })).repeats.map((r) => [r.id, r.people])).toEqual([[2, 1]])
    const hours = { takesAppointments: true, breakMinutes: 5, hours: [] }
    const tries: [string, string, unknown?][] = [
      ['PUT', '/api/portal/appointments/:id', { leaderId: 2, startsAt: at('15:00').toISOString(), notify: false }],
      ['DELETE', '/api/portal/appointments/:id?notify=no'],
      ['PUT', '/api/portal/schedules/:id', hours],
      ['POST', '/api/portal/schedules/:id/changes', { date: DAY, kind: 'closed' }],
      ['DELETE', '/api/portal/schedule-changes/:id'],
      ['GET', '/api/portal/outreach/:id'],
      ['POST', '/api/portal/outreach/:id/continue'],
      ['POST', '/api/portal/outreach/:id/stop'],
      ['GET', '/api/portal/outreach/repeats/:id'],
      ['PUT', '/api/portal/outreach/repeats/:id', { body: 'Hi', audience: 'All', who: 'all', changed: [], notBooked: null, withinDays: 0, months: 1, week: null, nextOn: DAY, was: DAY }],
      ['POST', '/api/portal/outreach/repeats/:id/skip', { nextOn: DAY }],
      ['DELETE', '/api/portal/outreach/repeats/:id'],
      ['GET', '/api/portal/messages/:id'],
      ['POST', '/api/portal/messages/:id', { body: 'Hi' }],
      ['POST', '/api/portal/messages/:id/read', { lastMessageId: 1 }],
      ['GET', '/api/portal/texts/:id/media'],
    ]
    const everything = async () =>
      JSON.stringify([
        await db.select().from(appointments).orderBy(asc(appointments.id)),
        await db.select().from(leaders).orderBy(asc(leaders.id)),
        await db.select().from(leaderHours),
        await db.select().from(leaderDateChanges),
        await db.select().from(outreachRepeats).orderBy(asc(outreachRepeats.id)),
        await db.select().from(textMessages).orderBy(asc(textMessages.id)),
      ])
    const before = await everything()
    for (const [method, path, body] of tries) {
      for (const id of ['1', '3']) {
        expect((await call(method, path.replace(':id', id), { cookie: elders, body })).status, `${method} ${path} ${id}`).toBe(404)
      }
    }
    expect(await everything()).toBe(before)
    // The same calls work on their own, so those refusals weren't for another reason. Cancelling goes last.
    for (const [method, path, body] of [...tries.filter(([m]) => m !== 'DELETE'), ...tries.filter(([m]) => m === 'DELETE')]) {
      expect((await call(method, path.replace(':id', '2'), { cookie: elders, body })).status, `${method} ${path} 2`).toBe(200)
    }
  })

  it('can’t be booked or moved onto another leader, or booked as another type', async () => {
    const { eq: elders } = await setUp()
    const booking = { typeId: 2, leaderId: 2, startsAt: at('15:00').toISOString(), name: 'Jo', phone: '801-555-0199' }
    const post = (extra: object) => call('POST', '/api/portal/appointments', { cookie: elders, body: { ...booking, ...extra } })
    expect((await post({ leaderId: 1 })).status).toBe(404)
    expect((await post({ typeId: 1 })).status).toBe(404)
    const move = { leaderId: 1, startsAt: at('16:00').toISOString(), notify: false }
    expect((await call('PUT', '/api/portal/appointments/2', { cookie: elders, body: move })).status).toBe(404)
    expect((await post({})).status).toBe(200)
  })
})

describe('appointment types', () => {
  it('can’t mix a presidency with other leaders', async () => {
    const { bishop } = await setUp()
    const type = { name: 'Ministering', minutes: 30, listed: true }
    const save = async (leaderIds: number[]) =>
      (await call('POST', '/api/portal/appointment-types', { cookie: bishop, body: { ...type, leaderIds } })).status
    expect(await save([1, 2])).toBe(400)
    expect(await save([2, 3])).toBe(400)
    expect(await save([2])).toBe(200)
    expect(await save([])).toBe(200)
    const put = await call('PUT', '/api/portal/appointment-types/1', { cookie: bishop, body: { ...type, leaderIds: [1, 3] } })
    expect(put.status).toBe(400)
  })
})

describe('a presidency’s lists', () => {
  it('offer only its own members and types, and never say who has seen the bishop', async () => {
    const { bishop, eq: elders } = await setUp()
    await db.insert(appointments).values([
      { wardId: 1, typeId: 1, leaderId: 1, startsAt: at('14:00'), endsAt: at('14:30'), name: 'Sam Lee', phone: '801-555-0101', memberId: 1 },
      { wardId: 1, typeId: 2, leaderId: 2, startsAt: at('16:00'), endsAt: at('16:30'), name: 'Sam Lee', phone: '801-555-0101', memberId: 1 },
    ])
    await db.insert(heGroups).values({ wardId: 1, name: 'Group', semester: 'Winter 2027' })
    await db.insert(heGroupMembers).values([{ wardId: 1, groupId: 1, name: 'Sam Lee' }, { wardId: 1, groupId: 1, name: 'Ann Poe' }])
    const seen = await json('GET /api/portal/outreach/people', { cookie: elders })
    expect(seen.people.map((p) => p.name)).toEqual(['Sam Lee'])
    expect(seen.people[0].booked.map((b) => b.typeId)).toEqual([2])
    expect(seen.types.map((t) => t.slug)).toEqual(['eq'])
    expect(seen.groups).toMatchObject([{ memberIds: [1], unmatched: [] }])
    expect((await json('GET /api/portal/outreach/people', { cookie: bishop })).people.find((p) => p.id === 1)!.booked).toHaveLength(2)
  })

  it('leave out members of the other one, whatever the page asks for', async () => {
    const { eq: elders, list } = await setUp()
    const id = await list(elders, [1, 2], 2)
    const { recipients } = await json('GET /api/portal/outreach/:id'.replace(':id', String(id)) as 'GET /api/portal/outreach/:id', { cookie: elders })
    expect(recipients.map((r) => r.name)).toEqual(['Sam Lee'])
    const body = { requestKey: randomUUID(), audience: 'x', body: 'Hi', typeId: null, memberIds: [2] }
    expect((await call('POST', '/api/portal/outreach', { cookie: elders, body })).status).toBe(400)
    const link = { ...body, requestKey: randomUUID(), body: '{booking link}', typeId: 1, memberIds: [1] }
    expect((await call('POST', '/api/portal/outreach', { cookie: elders, body: link })).status).toBe(404)
    const test = { body: 'Hi', typeId: null, memberId: 2 }
    expect((await call('POST', '/api/portal/outreach/test', { cookie: elders, body: test })).status).toBe(404)
  })

  it('are seen by the bishopric, and not by the other presidency', async () => {
    const { bishop, eq: elders, rs, list } = await setUp()
    await list(bishop, [1], null)
    await list(elders, [1], 2)
    const count = async (cookie: string) => (await json('GET /api/portal/outreach', { cookie })).lists.length
    expect([await count(bishop), await count(elders), await count(rs)]).toEqual([2, 1, 0])
  })
})

describe('a presidency’s texts', () => {
  it('are its own and the replies to them, and the rest of the conversation stays hidden', async () => {
    const { bishop, eq: elders, rs, list } = await setUp()
    await textIn(SAM, 'Before anything')
    await list(bishop, [1], null)
    await textIn(SAM, 'For the bishop')
    expect(await threads(elders)).toEqual([])
    expect(await bodies(elders, 1)).toBe(404)

    // The bishop and the elders both just texted, so nobody can tell who this answers.
    await list(elders, [1], 2)
    await textIn(SAM, 'For one of them')
    expect(await bodies(elders, 1)).toEqual([expect.stringContaining('/b/')])
    expect(await bodies(bishop, 1)).toContain('For one of them')

    await aWeekLater()
    await textIn(SAM, 'For the elders')
    expect(await threads(elders)).toMatchObject([{ id: 1, unread: true, last: { body: 'For the elders' } }])
    expect(await bodies(elders, 1)).toEqual([expect.stringContaining('/b/'), 'For the elders'])
    expect(await bodies(rs, 1)).toBe(404)

    // Once the bishop writes, the next reply is his.
    await call('POST', '/api/portal/messages/1', { cookie: bishop, body: { body: 'Can you come Sunday?' } })
    await textIn(SAM, 'Private answer')
    expect(await threads(elders)).toMatchObject([{ last: { body: 'For the elders' } }])
    expect(JSON.stringify(await bodies(elders, 1))).not.toMatch(/Private|Sunday|bishop|Before|one of them/)
    expect(await bodies(bishop, 1)).toHaveLength(8)
  })

  it('show a name and number, but not the member’s other details', async () => {
    const { bishop, eq: elders, list } = await setUp()
    await list(elders, [1], null)
    expect(await json('GET /api/portal/messages/1' as 'GET /api/portal/messages/:id', { cookie: elders })).toMatchObject({ name: 'Sam Lee', mobile: SAM, member: null })
    expect(await json('GET /api/portal/messages/1' as 'GET /api/portal/messages/:id', { cookie: bishop })).toMatchObject({ member: { email: 'sam@example.com' } })
  })

  it('count a reply on its list only when the reply was to them', async () => {
    const { bishop, eq: elders, list } = await setUp()
    const id = await list(elders, [1], null)
    const replied = async () => ((await (await call('GET', `/api/portal/outreach/${id}`, { cookie: elders })).json()) as { recipients: { replied: boolean }[] }).recipients[0].replied
    await call('POST', '/api/portal/messages/1', { cookie: bishop, body: { body: 'Hi' } })
    await textIn(SAM, 'To the bishop')
    expect(await replied()).toBe(false)
    await aWeekLater()
    await call('POST', '/api/portal/messages/1', { cookie: elders, body: { body: 'Hi again' } })
    await textIn(SAM, 'To the elders')
    expect(await replied()).toBe(true)
  })

  it('go with the leader for automatic texts, and a reminder still to come doesn’t claim a reply', async () => {
    const { eq: elders, bishop, list } = await setUp()
    const book = (id: number, clock: string) =>
      call('POST', '/api/portal/appointments', {
        cookie: bishop,
        body: { typeId: id, leaderId: id, startsAt: at(clock).toISOString(), name: 'Sam Lee', phone: '801-555-0101', textsOk: true },
      })
    await book(1, '15:00')
    expect(await threads(elders)).toEqual([])
    await book(2, '16:00')
    await list(bishop, [1], null)
    await textIn(SAM, 'Answering the bishop')
    const seen = JSON.stringify(await bodies(elders, 1))
    expect(seen).toContain('Elder Park')
    expect(seen).not.toMatch(/Bishop|Answering/)
    const reminders = (await db.select().from(textMessages)).filter((t) => t.reminder)
    expect(new Set(reminders.map((r) => r.organization))).toEqual(new Set([null, 'elders_quorum']))
  })

  it('stay put when an account changes role or is removed', async () => {
    const { bishop, eq: elders, rs, list } = await setUp()
    await list(elders, [1], null)
    await db.delete(portalUsers).where(eq(portalUsers.role, 'elders_quorum'))
    const { cookie } = await leader('elders_quorum')
    expect(await threads(cookie)).toHaveLength(1)
    await db.update(portalUsers).set({ role: 'relief_society' }).where(eq(portalUsers.role, 'elders_quorum'))
    expect([await threads(cookie), await threads(rs)]).toEqual([[], []])
    expect((await db.select().from(outreach))[0].organization).toBe('elders_quorum')
    expect(await threads(bishop)).toHaveLength(1)
  })

  it('marking all as read touches only what they can see', async () => {
    const { bishop, eq: elders, rs, list } = await setUp()
    await list(elders, [1], null)
    await textIn(SAM, 'Hi elders')
    await list(rs, [2], null)
    await textIn(ANN, 'Hi sisters')
    await call('POST', '/api/portal/messages/read', { cookie: elders })
    expect((await threads(elders)).map((t) => t.unread)).toEqual([false])
    expect((await threads(rs)).map((t) => t.unread)).toEqual([true])
    expect((await threads(bishop)).map((t) => t.unread)).toEqual([true, true])
  })
})

describe('who belongs to a presidency', () => {
  it('is chosen by the bishopric, not a clerk', async () => {
    await setUp()
    const { cookie } = await leader('clerk')
    const put = (body: object) => call('PUT', '/api/portal/leaders/1', { cookie, body })
    expect((await put({ organization: 'elders_quorum' })).status).toBe(403)
    expect((await put({ bio: 'Hello' })).status).toBe(200)
    const add = { name: 'New', calling: 'Counselor', organization: 'elders_quorum' }
    expect((await call('POST', '/api/portal/leaders', { cookie, body: add })).status).toBe(403)
  })

  it('can’t change once a leader has appointments, types or an account that would reveal them', async () => {
    const { bishop } = await setUp()
    const put = async (id: number, organization: string) =>
      (await call('PUT', `/api/portal/leaders/${id}`, { cookie: bishop, body: { organization } })).status
    expect(await put(1, 'elders_quorum')).toBe(409)
    expect(await put(2, 'elders_quorum')).toBe(200)
    await db.insert(leaders).values({ wardId: 1, name: 'New', calling: 'Counselor' })
    expect(await put(4, 'elders_quorum')).toBe(200)
    await addAccount('elders_quorum', { email: 'new@example.com', leaderId: 4 })
    expect(await put(4, '')).toBe(409)
    await db.delete(portalUsers).where(eq(portalUsers.leaderId, 4))
    await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: 2, leaderId: 4 })
    expect(await put(4, '')).toBe(409)
  })

  it('limits which leader its accounts can be, so nobody gets the bishop’s appointments on their calendar', async () => {
    const { bishop } = await setUp()
    const body = { name: 'Jo', email: 'jo@example.com', role: 'elders_quorum', password: 'a long temporary one' }
    const add = (leaderId: number) => call('POST', '/api/portal/accounts', { cookie: bishop, body: { ...body, leaderId } })
    expect((await add(1)).status).toBe(400)
    expect((await add(2)).status).toBe(200)
    const helper = await addAccount('secretary', { leaderId: 1 })
    const put = (change: object) => call('PUT', `/api/portal/accounts/${helper.id}`, { cookie: bishop, body: change })
    expect((await put({ role: 'elders_quorum' })).status).toBe(400)
    expect((await put({ role: 'elders_quorum', leaderId: 2 })).status).toBe(200)
    expect((await put({ leaderId: 3 })).status).toBe(400)
    const mine = await json('GET /api/portal/my-calendar', { cookie: await signIn(helper.email) })
    expect(mine.leader?.name).toBe('Elder Park')
  })

  it('isn’t shown to the public', async () => {
    await setUp()
    expect(JSON.stringify(await json('GET /api/leaders'))).not.toMatch(/organization|elders_quorum/)
  })
})
