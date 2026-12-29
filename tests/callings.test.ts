import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { moveTypedCallings } from '../server/callings.ts'
import { db } from '../server/db.ts'
import { appointments, appointmentTypeLeaders, appointmentTypes, leaderHours, leaders, members, portalUsers, textThreads } from '../server/schema.ts'
import { isWardLeader } from '../shared/callings.ts'
import { addDays, wardInstant, wardToday } from '../shared/time.ts'
import { addAccount, call, json, leader, resetDatabase, signIn } from './helpers.ts'

let cookie = ''
beforeEach(async () => {
  await resetDatabase()
  cookie = (await leader('clerk')).cookie
})

const member = async (name: string, extra: Partial<typeof members.$inferInsert> = {}) =>
  (await db.insert(members).values({ wardId: 1, name, ...extra }).returning())[0]
const add = (body: object) => json('POST /api/portal/leaders', { cookie, body })
const list = () => json('GET /api/portal/leaders', { cookie })
const save = (id: number, body: object) => call('PUT', `/api/portal/leaders/${id}`, { cookie, body })
const release = (id: number) => call('POST', `/api/portal/leaders/${id}/release`, { cookie })
const error = async (res: Response) => ((await res.json()) as { error: string }).error

/** An appointment with this leader, some days from now. */
const meet = async (leaderId: number, days: number, status: 'booked' | 'cancelled' = 'booked') => {
  const day = addDays(wardToday(), days)
  await db.insert(appointments).values({
    wardId: 1, leaderId, leaderName: 'Pat Lee', name: 'Jo', phone: '1', status, manageToken: `token-${leaderId}-${days}-${status}`,
    startsAt: wardInstant(day, '13:00'), endsAt: wardInstant(day, '13:30'),
  })
}

describe('adding a calling', () => {
  it('starts private and vacant', async () => {
    expect(await add({ calling: 'Greeter' })).toMatchObject({ name: 'TBD', memberId: null, listed: false, area: 'other', contactPublic: false })
  })

  it('takes a member’s name from the list, whatever was sent', async () => {
    const sam = await member('Sam Lee')
    expect(await add({ calling: 'Teacher', memberId: sam.id, name: 'Someone Else' })).toMatchObject({ name: 'Sam Lee', memberId: sam.id })
  })

  it('takes a typed name for someone who isn’t on the list', async () => {
    expect(await add({ calling: 'Bishop', name: 'Pat Lee' })).toMatchObject({ name: 'Pat Lee', memberId: null })
  })

  it('keeps nobody’s contact details on a vacant calling', async () => {
    const body = { calling: 'Clerk', phone: '801-555-0100', email: 'a@example.com', bio: 'Hi', contactPublic: true, since: '2026-01-04' }
    expect(await add(body)).toMatchObject({ phone: null, email: null, bio: null, contactPublic: false, since: null })
  })

  it('goes next to the same calling, or last', async () => {
    await add({ calling: 'Bishop', sortOrder: 1 })
    await add({ calling: 'Teacher' })
    await add({ calling: 'Greeter' })
    await add({ calling: 'teacher' })
    expect((await list()).map((row) => [row.calling, row.sortOrder])).toEqual([['Bishop', 1], ['Teacher', 2], ['teacher', 2], ['Greeter', 3]])
  })

  it('refuses a member or area that doesn’t exist', async () => {
    expect((await call('POST', '/api/portal/leaders', { cookie, body: { calling: 'Teacher', memberId: 99 } })).status).toBe(404)
    expect((await call('POST', '/api/portal/leaders', { cookie, body: { calling: 'Teacher', area: 'nursery' } })).status).toBe(400)
    expect(await list()).toEqual([])
  })
})

describe('who holds a calling', () => {
  it('can be chosen while it’s vacant', async () => {
    const sam = await member('Sam Lee')
    const { id } = await add({ calling: 'Teacher' })
    expect((await save(id, { memberId: sam.id, since: '2026-08-30' })).status).toBe(200)
    expect(await list()).toMatchObject([{ id, name: 'Sam Lee', memberId: sam.id, since: '2026-08-30' }])
  })

  it('can’t be replaced without a release', async () => {
    const [sam, ann] = [await member('Sam Lee'), await member('Ann Fox')]
    const { id } = await add({ calling: 'Teacher', memberId: sam.id })
    for (const body of [{ memberId: ann.id }, { memberId: null, name: 'Ann Fox' }]) {
      const res = await save(id, body)
      expect(res.status).toBe(409)
      expect(await error(res)).toContain('Release Sam Lee first')
    }
    const typed = await add({ calling: 'Bishop', name: 'Pat Lee' })
    for (const name of ['', 'TBD', ' tbd ']) expect((await save(typed.id, { name })).status, name).toBe(409)
    expect((await list()).map((row) => row.name).sort()).toEqual(['Pat Lee', 'Sam Lee'])
  })

  it('can be linked to a member, and unlinked, when they’re the same person', async () => {
    const pat = await member('Patrick Lee')
    const { id } = await add({ calling: 'Clerk', name: 'Pat Lee' })
    expect((await save(id, { memberId: pat.id })).status).toBe(200)
    expect(await list()).toMatchObject([{ name: 'Patrick Lee', memberId: pat.id }])
    expect((await save(id, { memberId: null })).status).toBe(200)
    expect(await list()).toMatchObject([{ name: 'Patrick Lee', memberId: null }])
    // A typed name can still be corrected.
    expect((await save(id, { name: 'Pat Lee' })).status).toBe(200)
    expect(await list()).toMatchObject([{ name: 'Pat Lee' }])
  })

  it('stays when something else about the calling changes', async () => {
    const sam = await member('Sam Lee')
    const { id } = await add({ calling: 'Teacher', memberId: sam.id })
    expect((await save(id, { calling: 'Sunday School Teacher', area: 'sunday_school' })).status).toBe(200)
    expect(await list()).toMatchObject([{ name: 'Sam Lee', memberId: sam.id, calling: 'Sunday School Teacher', area: 'sunday_school' }])
  })

  it('is only one person when two leaders fill it at once', async () => {
    const [sam, ann] = [await member('Sam Lee'), await member('Ann Fox')]
    const { id } = await add({ calling: 'Teacher' })
    const results = await Promise.all([save(id, { memberId: sam.id }), save(id, { memberId: ann.id })])
    expect(results.map((res) => res.status).sort()).toEqual([200, 409])
  })

  it('can’t be chosen while an old TBD row still has someone’s appointments or account', async () => {
    const [met, account] = [await add({ calling: 'Bishop' }), await add({ calling: 'Clerk' })]
    await meet(met.id, -7)
    await addAccount('secretary', { leaderId: account.id })
    for (const { id } of [met, account]) {
      const res = await save(id, { name: 'New Person' })
      expect(res.status).toBe(409)
      expect(await error(res)).toContain('Delete the calling')
    }
  })
})

describe('releasing someone', () => {
  it('ends their account right away, until the bishopric lets them back in', async () => {
    const { cookie: bishop } = await leader('bishopric')
    const [pat, deleted] = [await add({ calling: 'Executive Secretary', name: 'Pat Lee' }), await add({ calling: 'Assistant', name: 'Jo Lee' })]
    const account = await addAccount('secretary', { leaderId: pat.id, alertMobile: '+18015550177', alertsOkAt: new Date(), alertBackup: true })
    const other = await addAccount('secretary', { email: 'jo@example.com', leaderId: deleted.id })
    const theirs = await signIn(account.email)
    const [{ id: threadId }] = await db.insert(textThreads).values({ wardId: 1, mobile: '+18015550100', assignedTo: account.id }).returning()
    const opens = async (who: string) => (await call('GET', '/api/portal/messages', { cookie: who })).status
    expect(await opens(theirs)).toBe(200)

    expect((await release(pat.id)).status).toBe(200)
    expect(await opens(theirs)).toBe(401)
    await expect(signIn(account.email)).rejects.toThrow('401')
    expect(await db.select().from(textThreads)).toMatchObject([{ id: threadId, assignedTo: null }])
    expect((await db.select().from(portalUsers).where(eq(portalUsers.id, account.id)))[0]).toMatchObject({ alertMobile: null, alertsOkAt: null, alertBackup: false })

    // A clerk can release someone, but can't let them back in.
    const restore = (who: string) => call('POST', `/api/portal/accounts/${account.id}/restore`, { cookie: who })
    expect((await restore(cookie)).status).toBe(403)
    expect((await restore(bishop)).status).toBe(200)
    expect(await opens(theirs)).toBe(401)
    expect(await opens(await signIn(account.email))).toBe(200)

    // Deleting the calling does the same.
    expect((await call('DELETE', `/api/portal/leaders/${deleted.id}`, { cookie })).status).toBe(200)
    await expect(signIn(other.email)).rejects.toThrow('401')
  })

  it('never ends the last account that can manage accounts', async () => {
    const { id } = await add({ calling: 'Bishop', name: 'Pat Lee' })
    await addAccount('bishopric', { leaderId: id })
    for (const res of [await release(id), await call('DELETE', `/api/portal/leaders/${id}`, { cookie })]) {
      expect(res.status).toBe(409)
      expect(await error(res)).toContain('only account')
    }
    await addAccount('bishopric', { email: 'next@example.com' })
    expect((await release(id)).status).toBe(200)
  })

  it('leaves the calling vacant, with nothing of theirs for the next person', async () => {
    const pat = await member('Pat Lee')
    const [row] = await db
      .insert(leaders)
      .values({
        wardId: 1, name: 'Pat Lee', memberId: pat.id, calling: 'Elders Quorum President', area: 'elders_quorum', listed: true, featured: true,
        organization: 'elders_quorum', sortOrder: 4, phone: '801-555-0100', email: 'pat@example.com', bio: 'Hi', contactPublic: true,
        since: '2026-01-04', takesAppointments: true, breakMinutes: 5,
      })
      .returning()
    await db.insert(leaderHours).values({ wardId: 1, leaderId: row.id, weekday: 0, starts: '13:00', ends: '15:00' })
    const [type] = await db.insert(appointmentTypes).values({ wardId: 1, slug: 'visit', name: 'Visit' }).returning()
    await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: type.id, leaderId: row.id })
    const account = await addAccount('elders_quorum', { leaderId: row.id })
    await meet(row.id, -7)
    await meet(row.id, 7, 'cancelled')

    expect((await release(row.id)).status).toBe(200)
    const [vacant, ...others] = await list()
    expect(others).toEqual([])
    expect(vacant).toEqual({
      id: expect.any(Number), wardId: 1, name: 'TBD', memberId: null, calling: 'Elders Quorum President', area: 'elders_quorum', listed: true,
      featured: true, organization: 'elders_quorum', sortOrder: 4, phone: null, email: null, bio: null, contactPublic: false, since: null,
      takesAppointments: false, breakMinutes: 0,
    })
    expect(vacant.id).not.toBe(row.id)
    expect(await db.select().from(leaderHours)).toEqual([])
    expect(await db.select().from(appointmentTypeLeaders)).toEqual([])
    expect(await db.select().from(portalUsers).where(eq(portalUsers.id, account.id))).toMatchObject([{ leaderId: null }])
    // The past still says who it was with.
    expect(await db.select().from(appointments)).toMatchObject([{ leaderId: null, leaderName: 'Pat Lee' }, { leaderId: null, leaderName: 'Pat Lee' }])
    expect((await save(vacant.id, { name: 'Kim Ray' })).status).toBe(200)
  })

  it('waits until nobody is coming to meet them', async () => {
    const { id } = await add({ calling: 'Bishop', name: 'Pat Lee' })
    await meet(id, 7)
    const res = await release(id)
    expect(res.status).toBe(409)
    expect(await error(res)).toContain('Pat Lee still has upcoming appointments')
    expect(await list()).toMatchObject([{ id, name: 'Pat Lee' }])
    await db.update(appointments).set({ status: 'cancelled' })
    expect((await release(id)).status).toBe(200)
  })

  it('does nothing to a calling that’s already vacant, or that two people release at once', async () => {
    const { id } = await add({ calling: 'Greeter' })
    expect((await release(id)).status).toBe(409)
    const pat = await add({ calling: 'Clerk', name: 'Pat Lee' })
    const statuses = (await Promise.all([release(pat.id), release(pat.id)])).map((res) => res.status)
    expect(statuses).toContain(200)
    expect(statuses.filter((status) => status === 200)).toHaveLength(1)
    expect((await list()).map((row) => [row.calling, row.name])).toEqual([['Greeter', 'TBD'], ['Clerk', 'TBD']])
  })
})

describe('a member’s callings', () => {
  it('show on their record and in the inbox, and can’t be typed there', async () => {
    const sam = await member('Sam Lee', { phone: '801-555-0100', mobile: '+18015550100', calling: 'Typed long ago' })
    await member('Ann Fox')
    await add({ calling: 'Teacher', memberId: sam.id })
    await add({ calling: 'Chorister', memberId: sam.id })
    expect((await call('PUT', `/api/portal/members/${sam.id}`, { cookie, body: { calling: 'Bishop' } })).status).toBe(400)
    const people = await json('GET /api/portal/members', { cookie })
    expect(people.map((p) => [p.name, p.callings])).toEqual([['Ann Fox', []], ['Sam Lee', ['Teacher', 'Chorister']]])
    expect(JSON.stringify(people)).not.toContain('Typed long ago')
  })

  it('follow their name', async () => {
    const sam = await member('Sam Lee')
    await add({ calling: 'Teacher', memberId: sam.id })
    await add({ calling: 'Bishop', name: 'Sam Lee' })
    await call('PUT', `/api/portal/members/${sam.id}`, { cookie, body: { name: 'Sam Young' } })
    // The other one only shares the name.
    expect((await list()).map((row) => row.name)).toEqual(['Sam Young', 'Sam Lee'])
  })

  it('become vacant when the member is deleted', async () => {
    const sam = await member('Sam Lee')
    await add({ calling: 'Teacher', memberId: sam.id, listed: true, phone: '801-555-0100' })
    await add({ calling: 'Chorister', memberId: sam.id })
    expect((await call('DELETE', `/api/portal/members/${sam.id}`, { cookie })).status).toBe(200)
    const rows = await list()
    expect(rows.map((row) => [row.calling, row.name, row.memberId, row.phone])).toEqual([['Teacher', 'TBD', null, null], ['Chorister', 'TBD', null, null]])
  })

  it('keep the member from being deleted while people are coming to meet them', async () => {
    const pat = await member('Pat Lee')
    await add({ calling: 'Chorister', memberId: pat.id })
    const { id } = await add({ calling: 'Elders Quorum President', memberId: pat.id })
    await meet(id, 7)
    expect((await call('DELETE', `/api/portal/members/${pat.id}`, { cookie })).status).toBe(409)
    // Nothing changed, not even the calling without appointments.
    expect((await list()).map((row) => row.name)).toEqual(['Pat Lee', 'Pat Lee'])
    expect(await db.select().from(members)).toHaveLength(1)
  })
})

it('offers only leaders, not every calling, where people choose who to meet', async () => {
  const row = { name: 'Pat', listed: false, organization: null, takesAppointments: false }
  expect(isWardLeader(row)).toBe(false)
  expect(isWardLeader({ ...row, listed: true })).toBe(true)
  expect(isWardLeader({ ...row, organization: 'elders_quorum' })).toBe(true)
  expect(isWardLeader({ ...row, name: 'TBD', listed: true })).toBe(false)

  await add({ calling: 'Bishop', name: 'Pat Lee', listed: true })
  await add({ calling: 'Clerk', listed: true })
  await add({ calling: 'Teacher', name: 'Sam Lee' })
  const bishopric = await leader('bishopric')
  const schedules = await json('GET /api/portal/schedules', { cookie: bishopric.cookie })
  expect(schedules.leaders).toEqual([{ id: 1, name: 'Pat Lee', calling: 'Bishop', takesAppointments: false, breakMinutes: 0, hours: [], changes: [] }])
})

it('moves what was typed on members once, without showing it to the public', async () => {
  const sam = await member('Sam Lee', { calling: ' Sunday School Teacher ' })
  const ann = await member('Ann Fox', { calling: 'ward clerk' })
  await member('Jo Poe', { calling: ' ' })
  await add({ calling: 'Ward Clerk', memberId: ann.id, listed: true, sortOrder: 3 })
  expect(await moveTypedCallings()).toBe(1)
  expect((await list()).map((row) => [row.name, row.calling, row.memberId, row.area, row.listed])).toEqual([
    ['Ann Fox', 'Ward Clerk', ann.id, 'other', true],
    ['Sam Lee', 'Sunday School Teacher', sam.id, 'sunday_school', false],
  ])
  expect(await json('GET /api/leaders')).toHaveLength(1)

  // Running it again doesn't bring back someone who was released.
  const teacher = (await list()).find((row) => row.memberId === sam.id)
  await release(teacher?.id ?? 0)
  expect(await moveTypedCallings()).toBe(0)
  expect((await list()).filter((row) => row.memberId === sam.id)).toEqual([])
})
