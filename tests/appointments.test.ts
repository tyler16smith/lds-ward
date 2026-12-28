import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import { appointments, appointmentTypes, leaders } from '../server/schema.ts'
import { addDays, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { call, json, leader, resetDatabase } from './helpers.ts'

beforeEach(resetDatabase)

const DAY = addDays(wardToday(), 7)
const at = (clock: string) => wardInstant(DAY, clock).toISOString()

/** Leaders who are free 1:00 to 2:00 PM a week from today, and a 30 minute type they all hold. */
async function setUp(names = ['Lee']) {
  const { cookie } = await leader('secretary')
  const rows = await db
    .insert(leaders)
    .values(names.map((name, i) => ({ wardId: 1, name, calling: 'Bishop', sortOrder: i })))
    .returning()
  const hours = [{ weekday: weekday(DAY), starts: '13:00', ends: '14:00' }]
  for (const { id } of rows) {
    await call('PUT', `/api/portal/schedules/${id}`, {
      cookie,
      body: { takesAppointments: true, breakMinutes: 0, hours },
    })
  }
  const type = { name: 'Interview', minutes: 30, listed: true, leaderIds: rows.map((l) => l.id) }
  await json('POST /api/portal/appointment-types', { cookie, body: type })
  const [{ id: typeId }] = await db.select().from(appointmentTypes)
  const book = (clock: string, extra: object = {}) =>
    call('POST', '/api/appointments/book', {
      body: { typeId, startsAt: at(clock), name: 'Sam', phone: '801-555-0100', notes: 'Private note', ...extra },
    })
  const open = async () => (await json('GET /api/appointments/slots')).times.filter((t) => t.startsAt.startsWith(at('13:00').slice(0, 10)))
  return { cookie, leaders: rows, typeId, type, book, open }
}

/** Books a time and returns the path of its private link. */
const linkFrom = async (res: Response | Promise<Response>) => {
  const { manageToken } = (await (await res).json()) as { manageToken: string }
  return `/api/appointments/manage/${manageToken}`
}

const booked = () => db.select().from(appointments).where(eq(appointments.status, 'booked'))

describe('booking', () => {
  it('gives a time to one person when several press Book at once', async () => {
    const { book, open } = await setUp()
    const results = await Promise.all(['A', 'B', 'C', 'D'].map((name) => book('13:00', { name })))
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409])
    expect(await booked()).toHaveLength(1)
    expect((await open()).map((t) => t.startsAt)).toEqual([at('13:30')])
  })

  it('lets the database refuse an overlap even if the server missed it', async () => {
    const { leaders: [lee], typeId } = await setUp()
    const row = { wardId: 1, leaderId: lee.id, typeId, name: 'Sam', phone: '1' }
    await db.insert(appointments).values({ ...row, startsAt: new Date(at('13:00')), endsAt: new Date(at('13:30')) })
    const overlap = { ...row, startsAt: new Date(at('13:15')), endsAt: new Date(at('13:45')) }
    await expect(db.insert(appointments).values(overlap)).rejects.toThrow()
    await db.insert(appointments).values({ ...overlap, status: 'cancelled' })
    await db.insert(appointments).values({ ...row, startsAt: new Date(at('13:30')), endsAt: new Date(at('14:00')) })
  })

  it('refuses times that aren’t offered', async () => {
    const { book } = await setUp()
    for (const clock of ['12:30', '13:10', '14:00']) expect((await book(clock)).status, clock).toBe(409)
    expect((await book('13:00', { startsAt: new Date(Date.now() - 1000).toISOString() })).status).toBe(409)
    expect((await book('13:00', { typeId: 999 })).status).toBe(404)
  })

  it('gives “first available” to whoever has the fewest that week, then the next free leader', async () => {
    const { book, leaders: [lee, kim] } = await setUp(['Lee', 'Kim'])
    expect((await book('13:00', { leaderId: lee.id })).status).toBe(200)
    expect(await (await book('13:30')).json()).toMatchObject({ leaderName: 'Kim' })
    expect((await book('13:00', { leaderId: lee.id })).status).toBe(409)
    expect(await (await book('13:00')).json()).toMatchObject({ leaderName: 'Kim' })
    expect((await book('13:00')).status).toBe(409)
    expect((await booked()).filter((a) => a.leaderId === kim.id)).toHaveLength(2)
  })

  it('fills every free leader when people race for “first available”', async () => {
    const { book } = await setUp(['Lee', 'Kim', 'Ray'])
    const results = await Promise.all(Array.from({ length: 5 }, () => book('13:00')))
    expect(results.filter((r) => r.status === 200)).toHaveLength(3)
    expect(new Set((await booked()).map((a) => a.leaderId)).size).toBe(3)
  })
})

describe('the private link', () => {
  it('shows, moves and cancels the appointment, and opens the old time again', async () => {
    const { book, open } = await setUp()
    const path = await linkFrom(book('13:00'))
    const seen = await (await call('GET', path)).text()
    expect(JSON.parse(seen)).toMatchObject({ leaderName: 'Lee', typeName: 'Interview', status: 'booked', startsAt: at('13:00') })
    for (const secret of ['Sam', '801-555-0100', 'Private note']) expect(seen).not.toContain(secret)

    expect((await call('PUT', path, { body: { startsAt: at('13:30') } })).status).toBe(200)
    expect((await open()).map((t) => t.startsAt)).toEqual([at('13:00')])

    expect((await call('DELETE', path)).status).toBe(200)
    expect((await call('DELETE', path)).status).toBe(409)
    expect((await call('PUT', path, { body: { startsAt: at('13:00') } })).status).toBe(409)
    expect(await open()).toHaveLength(2)
    expect((await db.select().from(appointments))[0].notes).toBeNull()
  })

  it('keeps the old time when the new one is taken', async () => {
    const { book } = await setUp()
    const path = await linkFrom(book('13:00'))
    await book('13:30')
    const moved = await call('PUT', path, { body: { startsAt: at('13:30') } })
    expect(moved.status).toBe(409)
    expect((await booked()).map((a) => a.startsAt?.toISOString()).sort()).toEqual([at('13:00'), at('13:30')])
  })

  it('stays with the same leader when it can', async () => {
    const { book, leaders: [lee] } = await setUp(['Lee', 'Kim'])
    const path = await linkFrom(book('13:00', { leaderId: lee.id }))
    await call('PUT', path, { body: { startsAt: at('13:30') } })
    expect(await booked()).toMatchObject([{ leaderName: 'Lee' }])
  })

  it('works for nobody else', async () => {
    const { book } = await setUp()
    await book('13:00')
    for (const method of ['GET', 'DELETE']) expect((await call(method, '/api/appointments/manage/guess')).status).toBe(404)
    expect((await call('PUT', '/api/appointments/manage/guess', { body: { startsAt: at('13:30') } })).status).toBe(404)
  })
})

describe('the portal', () => {
  it('tells a secretary that a note exists, but only the bishopric what it says', async () => {
    const { book, cookie } = await setUp()
    await book('13:00')
    const seen = await (await call('GET', '/api/portal/appointments', { cookie })).text()
    expect(seen).not.toContain('Private note')
    expect(JSON.parse(seen).bookings).toMatchObject([{ name: 'Sam', notes: null, hasNotes: true }])
    const bishop = await leader('bishopric')
    const { bookings } = await json('GET /api/portal/appointments', { cookie: bishop.cookie })
    expect(bookings).toMatchObject([{ notes: 'Private note', hasNotes: true }])
  })

  it('books, moves and cancels by hand, even outside the hours, but never on top of another', async () => {
    const { cookie, typeId, leaders: [lee] } = await setUp()
    const add = (clock: string) =>
      call('POST', '/api/portal/appointments', {
        cookie,
        body: { typeId, leaderId: lee.id, startsAt: at(clock), name: 'Caller', phone: '801-555-0101' },
      })
    expect((await add('18:00')).status).toBe(200)
    expect((await add('18:15')).status).toBe(409)
    expect((await add('18:30')).status).toBe(200)
    const [first] = await booked()
    const path = `/api/portal/appointments/${first.id}`
    const move = (clock: string) => call('PUT', path, { cookie, body: { leaderId: lee.id, startsAt: at(clock) } })
    expect((await move('18:20')).status).toBe(409)
    expect((await move('17:00')).status).toBe(200)
    expect((await db.select().from(appointments).where(eq(appointments.id, first.id)))[0].endsAt?.toISOString()).toBe(at('17:30'))
    expect((await call('DELETE', path, { cookie })).status).toBe(200)
    expect((await call('DELETE', path, { cookie })).status).toBe(404)
  })

  it('changes hours, days off and types, and the open times follow', async () => {
    const { cookie, open, leaders: [lee], type, typeId } = await setUp()
    expect(await open()).toHaveLength(2)
    const change = (body: object) => call('POST', `/api/portal/schedules/${lee.id}/changes`, { cookie, body })
    expect((await change({ date: DAY, kind: 'extra' })).status).toBe(400)
    expect((await change({ date: DAY, kind: 'closed', starts: '14:00', ends: '13:00' })).status).toBe(400)
    expect((await change({ date: DAY, kind: 'closed' })).status).toBe(200)
    expect(await open()).toHaveLength(0)
    const { leaders: [saved] } = await json('GET /api/portal/schedules', { cookie })
    await call('DELETE', `/api/portal/schedule-changes/${saved.changes[0].id}`, { cookie })
    expect(await open()).toHaveLength(2)

    // Saving the same leader again must not lose them.
    const edit = (body: object) => call('PUT', `/api/portal/appointment-types/${typeId}`, { cookie, body: { ...type, ...body } })
    expect((await edit({ minutes: 15 })).status).toBe(200)
    expect(await open()).toHaveLength(4)
    expect((await edit({ listed: false })).status).toBe(200)
    expect((await json('GET /api/appointments/slots')).types).toEqual([])
    const unlisted = (await (await call('GET', '/api/appointments/slots?type=interview')).json()) as { times: unknown[] }
    expect(unlisted).toMatchObject({ types: [], type: { name: 'Interview' } })
    expect(unlisted.times.length).toBeGreaterThan(0)
    expect((await edit({ leaderIds: [] })).status).toBe(200)
    expect(await (await call('GET', '/api/appointments/slots?type=interview')).json()).toMatchObject({ leaders: [], times: [] })
  })

  it('keeps the booking when its leader is deleted', async () => {
    const { book, leaders: [lee] } = await setUp()
    await book('13:00')
    await db.delete(leaders).where(eq(leaders.id, lee.id))
    expect(await booked()).toMatchObject([{ leaderId: null, leaderName: 'Lee', name: 'Sam' }])
  })
})
