import { asc, eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { appointments, appointmentTypeLeaders, appointmentTypes, heGroupMembers, heGroups, leaderHours, leaders, members, outreach, outreachRecipients, textMessages, textStops, textThreads, textSignups } from '../server/schema.ts'
import { canSendList, fillIn, firstName, hasLink, measure, unknownBlanks } from '../shared/outreach.ts'
import { plainPunctuation } from '../shared/texting.ts'
import { addDays, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { sendWaiting } from '../server/queue.ts'
import { bird, NUMBERS, offline, refuse, SITE, startBird } from './bird.ts'
import { call, json, leader, linkIn, resetDatabase, signUpPhones } from './helpers.ts'

const DAY = addDays(wardToday(), 7)
const at = (clock: string) => wardInstant(DAY, clock)

beforeEach(async () => {
  await resetDatabase()
  // Noon, so these pass at any hour.
  vi.useFakeTimers({ toFake: ['Date'], now: wardInstant(wardToday(), '12:00') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await startBird()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const numberOf = (i: number) => `801555${String(1000 + i)}`
/** Members who agreed to texts, named "Person1 Test" and so on. */
const addPeople = async (count: number, { agreed = true, ...extra }: Partial<typeof members.$inferInsert> & { agreed?: boolean } = {}) => {
  if (agreed) await signUpPhones(Array.from({ length: count }, (_, i) => `+1${numberOf(i)}`))
  return db
    .insert(members)
    .values(
      Array.from({ length: count }, (_, i) => ({ wardId: 1,
        name: `Person${i + 1} Test`,
        phone: numberOf(i),
        mobile: `+1${numberOf(i)}`,
        email: `person${i + 1}@example.com`,
        ...extra,
      })),
    )
    .returning()
}

async function setUp() {
  const { cookie } = await leader('secretary')
  const [bishop] = await db.insert(leaders).values({ wardId: 1, name: 'Bishop Lee', calling: 'Bishop', takesAppointments: true, breakMinutes: 0 }).returning()
  const [type] = await db.insert(appointmentTypes).values({ wardId: 1, slug: 'tithing', name: 'Tithing Declaration', minutes: 30 }).returning()
  await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: type.id, leaderId: bishop.id })
  await db.insert(leaderHours).values({ wardId: 1, leaderId: bishop.id, weekday: weekday(DAY), starts: '13:00', ends: '18:00' })
  const save = (memberIds: number[], extra: object = {}) =>
    call('POST', '/api/portal/outreach', {
      cookie,
      body: {
        requestKey: randomUUID(),
        audience: 'Everyone',
        body: 'Hi {first name}, book here: {booking link}',
        typeId: type.id,
        memberIds,
        ...extra,
      },
    })
  const saved = async (memberIds: number[], extra?: object) => ((await (await save(memberIds, extra)).json()) as { id: number }).id
  const batch = async (id: number) => {
    const res = await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })
    return { status: res.status, ...((await res.json()) as { waiting: number; trouble: boolean }) }
  }
  const results = async (id: number) =>
    (await (await call('GET', `/api/portal/outreach/${id}`, { cookie })).json()) as {
      recipients: { name: string; outcome: string; skipReason: string | null; replied: boolean; booked: boolean }[]
    }
  return { cookie, bishop, type, save, saved, batch, results }
}
const recipients = () => db.select().from(outreachRecipients).orderBy(asc(outreachRecipients.id))
const tokenIn = async (body: string) => /\/b\/(\w+)$/.exec(await linkIn(body))![1]

describe('sending a list', () => {
  it('texts each person once, with their own name and link', async () => {
    const people = await addPeople(3)
    const { saved, batch } = await setUp()
    const id = await saved(people.map((p) => p.id))
    expect(bird.sent).toEqual([])
    expect(await batch(id)).toEqual({ status: 200, waiting: 0, trouble: false })
    expect(bird.sent.map((s) => s.to).sort()).toEqual(people.map((p) => p.mobile))
    const tokens = (await recipients()).map((r) => r.token)
    expect(new Set(tokens).size).toBe(3)
    const { text } = bird.sent.find((s) => s.to === people[0].mobile)!
    expect(text).toMatch(/^Test Exec Sec: Hi Person1, book here: \S+ - secretary Save this number as Test Executive Secretary\. Reply STOP to opt out\.$/)
    expect(await linkIn(text)).toBe(`${SITE}/${FIRST_WARD}/b/${tokens[0]}`)
    // Their second text from a number says who it's from, and doesn't need the rest of the introduction.
    await batch(await saved([people[0].id], { body: 'Again: {booking link}' }))
    expect(bird.sent.at(-1)!.text).toMatch(/^Test Exec Sec: Again: \S+ - secretary$/)
    // News for the ward goes from the Ward number, which is new to them.
    await batch(await saved([people[0].id], { body: 'Hello', typeId: null }))
    expect(bird.sent.at(-1)).toMatchObject({ from: NUMBERS.ward, text: expect.stringMatching(/^Test Ward: Hello - secretary Save this number as Test Ward\. /) })
  })

  it('goes out 20 at a time, and two open tabs text nobody twice', async () => {
    const people = await addPeople(50)
    const { saved, batch } = await setUp()
    const id = await saved(people.map((p) => p.id))
    expect((await batch(id)).waiting).toBe(30)
    expect(bird.sent).toHaveLength(20)
    await Promise.all([batch(id), batch(id), batch(id)])
    await batch(id)
    expect(bird.sent.map((s) => s.to).sort()).toEqual(people.map((p) => p.mobile).sort())
  })

  it('makes one list however many times Send is pressed', async () => {
    const people = await addPeople(2)
    const { saved } = await setUp()
    const requestKey = randomUUID()
    const ids = await Promise.all([1, 2, 3].map(() => saved(people.map((p) => p.id), { requestKey })))
    expect(new Set(ids).size).toBe(1)
    expect(await db.select().from(outreach)).toHaveLength(1)
    expect(await recipients()).toHaveLength(2)
  })

  it('checks consent and STOP again as each text goes', async () => {
    const people = await addPeople(4)
    const { saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    await db.insert(textStops).values({ group: 'executive_secretary', mobile: people[0].mobile!, stopped: true, at: new Date() })
    await db.update(textSignups).set({ leftAt: new Date() }).where(eq(textSignups.mobile, people[1].mobile!))
    await db.delete(members).where(eq(members.id, people[2].id))
    expect((await batch(id)).waiting).toBe(0)
    expect(bird.sent.map((s) => s.to)).toEqual([people[3].mobile])
    expect((await results(id)).recipients.map((r) => [r.outcome, r.skipReason])).toEqual([
      ['skipped', 'opted_out'],
      ['skipped', 'no_consent'],
      ['sent', null],
    ])
  })

  it('stops when Bird is down, and never retries a text that may have gone', async () => {
    const people = await addPeople(12)
    const { saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    bird.next = Array(10).fill(offline)
    expect(await batch(id)).toMatchObject({ waiting: 7, trouble: true })
    expect((await results(id)).recipients.filter((r) => r.outcome === 'unknown')).toHaveLength(5)
    expect(await batch(id)).toMatchObject({ waiting: 0, trouble: false })
    expect(bird.sent).toHaveLength(7)
    expect(await batch(id)).toMatchObject({ waiting: 0 })
    expect(bird.sent).toHaveLength(7)
  })

  it('leaves texts Bird was too busy for to the job, once each', async () => {
    const people = await addPeople(3)
    const { saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    bird.next = [refuse(429, 'E01003', { 'Retry-After': '30' })]
    expect(await batch(id)).toMatchObject({ waiting: 0 })
    expect(bird.sent).toHaveLength(2)
    expect((await results(id)).recipients.map((r) => r.outcome).sort()).toEqual(['sending', 'sent', 'sent'])
    vi.setSystemTime(wardInstant(wardToday(), '20:30'))
    await sendWaiting()
    expect(bird.sent).toHaveLength(2)
    vi.setSystemTime(wardInstant(addDays(wardToday(), 1), '09:10'))
    await Promise.all([sendWaiting(), sendWaiting()])
    expect(bird.sent.map((s) => s.to).sort()).toEqual(people.map((p) => p.mobile))
  })

  it('keeps going when the problem is one person’s number', async () => {
    const people = await addPeople(6)
    const { saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    bird.next = Array(5).fill(refuse(422, 'E12087'))
    expect(await batch(id)).toMatchObject({ waiting: 0, trouble: false })
    expect((await results(id)).recipients.map((r) => r.outcome).sort()).toEqual([...Array(5).fill('failed'), 'sent'])
  })

  it('picks up people a dead batch took, unless their text was saved', async () => {
    const people = await addPeople(3)
    const { saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    const [first, second] = await recipients()
    const take = (claimedAt: Date) =>
      db.update(outreachRecipients).set({ status: 'sending', claimedAt })
    const [thread] = await db.insert(textThreads).values({ wardId: 1, mobile: people[0].mobile! }).returning()
    const old = new Date(Date.now() - 60 * 60 * 1000)
    await db.insert(textMessages).values({ wardId: 1,
      threadId: thread.id, direction: 'out', body: 'x', kind: 'list', status: 'queued', recipientId: first.id, createdAt: old,
    })
    // Another batch may still be working on them.
    await take(new Date())
    await batch(id)
    expect(bird.sent).toEqual([])
    // Postgres keeps its own clock, so well before any hour this test pretends it is.
    await take(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000))
    await batch(id)
    expect(bird.sent.map((s) => s.to).sort()).toEqual([people[1].mobile, people[2].mobile])
    expect(second.status).toBe('queued')
    expect((await results(id)).recipients.map((r) => r.outcome)).toEqual(['unknown', 'sent', 'sent'])
  })

  it('the database itself refuses a second text for the same person on a list', async () => {
    const people = await addPeople(1)
    const { saved, batch } = await setUp()
    const id = await saved([people[0].id])
    await batch(id)
    await db.update(outreachRecipients).set({ status: 'queued' })
    await batch(id)
    expect(bird.sent).toHaveLength(1)
    expect((await recipients())[0].status).toBe('done')
  })

  it('only sends between 9 AM and 8 PM, though a test can go any time', async () => {
    const [person] = await addPeople(1)
    const { cookie, save, saved, batch } = await setUp()
    const id = await saved([person.id])
    vi.setSystemTime(wardInstant(wardToday(), '20:00'))
    expect((await batch(id)).status).toBe(409)
    expect((await save([person.id])).status).toBe(409)
    expect(bird.sent).toEqual([])
    const res = await call('POST', '/api/portal/outreach/test', { cookie, body: { body: 'Hi {first name}', memberId: person.id } })
    expect(res.status).toBe(200)
    expect(bird.sent[0].text).toContain('Hi Person1')
  })

  it('leaves out the rest when someone stops it', async () => {
    const people = await addPeople(25)
    const { cookie, saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    await batch(id)
    expect((await call('POST', `/api/portal/outreach/${id}/stop`, { cookie })).status).toBe(200)
    expect((await batch(id)).waiting).toBe(0)
    expect(bird.sent).toHaveLength(20)
    expect((await results(id)).recipients.filter((r) => r.skipReason === 'stopped')).toHaveLength(5)
  })

  it('refuses blanks it can’t fill, a link to nothing, and tests to people who didn’t agree', async () => {
    const [person] = await addPeople(1, { agreed: false })
    const { cookie, save } = await setUp()
    expect((await save([person.id], { body: 'Hi {name}' })).status).toBe(400)
    expect((await save([person.id], { typeId: null })).status).toBe(400)
    expect((await save([])).status).toBe(400)
    expect((await save([99999])).status).toBe(400)
    expect(await db.select().from(outreach)).toEqual([])
    const test = await call('POST', '/api/portal/outreach/test', { cookie, body: { body: 'Hi', memberId: person.id } })
    expect(test.status).toBe(409)
    expect(bird.sent).toEqual([])
  })

  it('texts only test numbers while the real site is testing, and says why the rest were skipped', async () => {
    const people = await addPeople(2)
    const { cookie, saved, batch, results } = await setUp()
    vi.stubEnv('LIVE_SMS_ENABLED', 'test')
    vi.stubEnv('TEXTING_TEST_NUMBERS', numberOf(0))
    const id = await saved(people.map((p) => p.id))
    await batch(id)
    expect(bird.sent.map((s) => s.to)).toEqual([people[0].mobile])
    expect((await results(id)).recipients.map((r) => r.skipReason)).toEqual([null, 'testing'])
    const test = await call('POST', '/api/portal/outreach/test', { cookie, body: { body: 'Hi', memberId: people[1].id } })
    expect(test.status).toBe(409)
  })

  it('sends nothing while texting is off', async () => {
    const [person] = await addPeople(1)
    const { save } = await setUp()
    vi.stubEnv('LIVE_SMS_ENABLED', '')
    expect((await save([person.id])).status).toBe(503)
  })
})

describe('results', () => {
  it('shows who booked and who replied', async () => {
    const people = await addPeople(3)
    const { cookie, type, saved, batch, results } = await setUp()
    const id = await saved(people.map((p) => p.id))
    await batch(id)
    // One books on the ordinary page, matched by phone number. One texts back.
    await json('POST /api/appointments/book', { body: { typeId: type.id, startsAt: at('13:00'), name: 'Me', phone: numberOf(0) } })
    const [thread] = await db.select().from(textThreads).where(eq(textThreads.mobile, people[1].mobile!))
    await db.insert(textMessages).values({ wardId: 1, threadId: thread.id, direction: 'in', body: 'Hi', kind: 'person', status: 'received', numberGroup: 'executive_secretary' })
    expect((await results(id)).recipients.map((r) => [r.booked, r.replied])).toEqual([[true, false], [false, true], [false, false]])
    const { lists } = await json('GET /api/portal/outreach', { cookie })
    expect(lists[0]).toMatchObject({ people: 3, waiting: 0, booked: 1, authorName: 'secretary' })

    await db.update(appointments).set({ status: 'cancelled' })
    expect((await results(id)).recipients[0].booked).toBe(false)
  })

  it('goes away with old texts and with the member', async () => {
    const people = await addPeople(2)
    const { cookie, saved, batch } = await setUp()
    const id = await saved(people.map((p) => p.id))
    await batch(id)
    const { cookie: bishopric } = await leader('bishopric')
    expect((await call('DELETE', `/api/portal/members/${people[0].id}`, { cookie: bishopric })).status).toBe(200)
    expect(await recipients()).toHaveLength(1)
    expect((await call('GET', `/api/portal/outreach/${id}`, { cookie })).status).toBe(200)

    const longAgo = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000)
    await db.update(outreach).set({ createdAt: longAgo })
    await db.update(textMessages).set({ createdAt: longAgo })
    const daily = await app.request('/api/cron/daily', { headers: { Authorization: 'Bearer a-long-enough-secret' } })
    expect(await daily.json()).toMatchObject({ listsDeleted: 1, textsDeleted: 1, failed: [] })
    expect(await recipients()).toEqual([])
  })
})

describe('choosing people', () => {
  it('says who can’t be texted, who booked, and who is in a home evening group', async () => {
    const [ann, ben] = await addPeople(2)
    await db.insert(members).values([
      { wardId: 1, name: 'No Number' },
      { wardId: 1, name: 'Same Name', phone: numberOf(50), mobile: `+1${numberOf(50)}` },
      { wardId: 1, name: 'Same Name', phone: numberOf(51), mobile: `+1${numberOf(51)}` },
    ])
    const { cookie, type } = await setUp()
    const [group] = await db.insert(heGroups).values({ wardId: 1, name: 'Group 1', semester: 'Winter 2027' }).returning()
    await db.insert(heGroupMembers).values(
      ['person1  test', 'Same Name', 'Nobody Known'].map((name) => ({ wardId: 1, groupId: group.id, name })),
    )
    await json('POST /api/appointments/book', { body: { typeId: type.id, startsAt: at('13:00'), name: 'x', phone: numberOf(1) } })
    const found = await json('GET /api/portal/outreach/people', { cookie })
    expect(found.groups).toEqual([{ id: group.id, name: 'Group 1, Winter 2027', memberIds: [ann.id], unmatched: ['Nobody Known', 'Same Name'] }])
    const by = (name: string) => found.people.find((p) => p.name === name)!
    expect(by(ann.name)).toMatchObject({ blocked: null, booked: [], texted: [], toldStop: [] })
    expect(by(ben.name)).toMatchObject({ texted: ['executive_secretary'], toldStop: ['executive_secretary'] })
    expect(by(ben.name).booked).toEqual([{ typeId: type.id, at: at('13:00').toISOString() }])
    expect(by('No Number').blocked).toBe('no_number')
    expect(by('Same Name').blocked).toBe('no_consent')
    // The page needs names, not numbers or emails.
    expect(JSON.stringify(found)).not.toMatch(/801555|example\.com/)
  })
})

describe('booking from the link', () => {
  async function invite(extra: Partial<typeof members.$inferInsert> = {}) {
    const [person] = await addPeople(1, { name: 'Sarah Secret', ...extra })
    const tools = await setUp()
    const id = await tools.saved([person.id])
    await tools.batch(id)
    return { ...tools, person, id, token: await tokenIn(bird.sent[0].text) }
  }

  it('shows a first name and nothing else about them', async () => {
    const { token } = await invite()
    const seen = await json(`GET /api/invite/${token}` as 'GET /api/invite/:token')
    expect(seen).toEqual({
      firstName: 'Sarah',
      type: { slug: 'tithing', name: 'Tithing Declaration', description: null, minutes: 30 },
      booked: false,
    })
    expect((await call('GET', '/api/invite/nope')).status).toBe(404)
  })

  it('books as the member without giving their details away', async () => {
    const { token, person, id, results } = await invite()
    const path = `/api/invite/${token}`
    const res = await call('POST', path, { body: { startsAt: at('13:00'), notes: 'Private', name: 'Someone Else' } })
    expect(res.status).toBe(200)
    expect(await res.text()).not.toMatch(/Secret|801555|example\.com|Private/)
    const [booking] = await db.select().from(appointments)
    expect(booking).toMatchObject({ name: 'Sarah Secret', phone: person.phone, memberId: person.id, textsOk: true, notes: 'Private' })
    expect((await results(id)).recipients[0].booked).toBe(true)
    expect(await (await call('GET', path)).json()).toMatchObject({ booked: true })
    expect((await call('POST', path, { body: { startsAt: at('14:00') } })).status).toBe(409)
    expect(await db.select().from(appointments)).toHaveLength(1)
  })

  it('sends no reminders to someone who took back their consent, whatever the page sends', async () => {
    const { token, person } = await invite()
    await db.update(textSignups).set({ leftAt: new Date() }).where(eq(textSignups.mobile, person.mobile!))
    await call('POST', `/api/invite/${token}`, { body: { startsAt: at('13:00') } })
    expect(bird.sent).toHaveLength(1)
  })

  it('stops working when a leader turns the list’s links off', async () => {
    const { token, id, cookie } = await invite()
    expect((await call('DELETE', `/api/portal/outreach/${id}/links`, { cookie })).status).toBe(200)
    expect((await call('GET', `/api/invite/${token}`)).status).toBe(404)
    expect((await call('POST', `/api/invite/${token}`, { body: { startsAt: at('13:00') } })).status).toBe(404)
    expect(await db.select().from(appointments)).toEqual([])
  })

  it('stops working after 60 days, and when the member is deleted', async () => {
    const { token, person } = await invite()
    const works = async () => (await call('GET', `/api/invite/${token}`)).status
    const madeAgo = (days: number) =>
      db.update(outreach).set({ createdAt: new Date(Date.now() - days * 24 * 60 * 60 * 1000) })
    await madeAgo(59)
    expect(await works()).toBe(200)
    await madeAgo(61)
    expect(await works()).toBe(404)
    await madeAgo(1)
    await db.delete(members).where(eq(members.id, person.id))
    expect(await works()).toBe(404)
  })
})

describe('messages', () => {
  it('fills in names and links', () => {
    expect(firstName('Sam Lee')).toBe('Sam')
    expect(firstName('Lee, Sam Q')).toBe('Sam')
    expect(fillIn('Hi { First  Name }: {booking link} $& {x}', { name: 'Sam Lee', link: 'L$1' })).toBe('Hi Sam: L$1 $& {x}')
    // What messages saved before there were templates call it.
    expect([hasLink('{Booking Link}'), hasLink('{link}')]).toEqual([true, true])
    expect(unknownBlanks('{first name} {name} {link}')).toEqual(['{name}'])
  })

  it('counts what a text costs', () => {
    expect(measure('a'.repeat(160)).texts).toBe(1)
    expect(measure('a'.repeat(161)).texts).toBe(2)
    expect(measure('a'.repeat(307)).texts).toBe(3)
    expect(measure('€'.repeat(81))).toMatchObject({ length: 162, texts: 2, unusual: [] })
    expect(measure(`${'a'.repeat(70)}’`)).toMatchObject({ texts: 2, unusual: ['’'] })
    expect(measure('🎉')).toMatchObject({ length: 2, texts: 1, unusual: ['🎉'] })
    expect(plainPunctuation('“It’s” – now…')).toBe('"It\'s" - now...')
  })

  it('knows the hours for lists', () => {
    const ok = (clock: string) => canSendList(wardInstant('2027-01-10', clock))
    expect([ok('08:59'), ok('09:00'), ok('19:59'), ok('20:00')]).toEqual([false, true, true, false])
  })
})
