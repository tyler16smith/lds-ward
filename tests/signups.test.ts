import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import { sacramentPrograms } from '../server/schema.ts'
import { addDays } from '../src/lib/dates.ts'
import { wardToday } from '../shared/time.ts'
import { call, json, leader, resetDatabase } from './helpers.ts'

beforeEach(resetDatabase)

describe('date nights and rides', () => {
  it('stop filling up when the spots are gone', async () => {
    const night = { host: 'Alex', activity: 'Bowling', guySpots: 1, girlSpots: 0, meetAt: 'Lobby' }
    const { id } = await json('POST /api/datenight', { body: night })
    const join = (gender: string) => call('POST', `/api/datenight/${id}/join`, { body: { name: 'Sam', gender } })
    expect((await join('guy')).status).toBe(200)
    expect((await join('guy')).status).toBe(409)
    expect((await join('girl')).status).toBe(409)

    const ride = { kind: 'offer', name: 'Alex', destination: 'Temple', whenText: 'Friday' }
    const limited = await json('POST /api/rides', { body: { ...ride, seats: 1 } })
    const open = await json('POST /api/rides', { body: ride })
    const ask = (rideId: number) => call('POST', `/api/rides/${rideId}/join`, { body: { name: 'Sam' } })
    expect([(await ask(limited.id)).status, (await ask(limited.id)).status]).toEqual([200, 409])
    expect([(await ask(open.id)).status, (await ask(open.id)).status]).toEqual([200, 200])
  })

  it('can be removed with the manage token or by a leader with access', async () => {
    const { cookie } = await leader('activities')
    const ride = { kind: 'need', name: 'Alex', destination: 'Temple', whenText: 'Friday' }
    const post = async () => json('POST /api/rides', { body: ride })
    const a = await post()
    const b = await post()
    await call('POST', `/api/rides/${a.id}/join`, { body: { name: 'Sam' } })
    expect((await call('DELETE', `/api/rides/${a.id}`)).status).toBe(403)
    expect((await call('DELETE', `/api/rides/${a.id}?token=${b.manageToken}`)).status).toBe(403)
    expect((await call('DELETE', `/api/rides/${a.id}?token=${a.manageToken}`)).status).toBe(200)
    expect((await call('DELETE', `/api/rides/${b.id}`, { cookie })).status).toBe(200)
  })
})

describe('public forms', () => {
  it('are rate limited', async () => {
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await call('POST', '/api/prayer', { body: { name: 'Sam' } })).status)
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true)
    expect(statuses[60]).toBe(429)
  })

  it('explain bad input', async () => {
    const res = await call('POST', '/api/prayer', { body: { name: ' ' } })
    expect([res.status, await res.json()]).toEqual([400, { error: 'Name is required.' }])
    expect((await call('GET', '/api/nope')).status).toBe(404)
  })
})

it('shows the next sacrament program rather than one far ahead', async () => {
  const today = wardToday()
  await db.insert(sacramentPrograms).values([
    { wardId: 1, date: addDays(today, -7), presiding: 'Last week', published: true },
    { wardId: 1, date: addDays(today, 3), presiding: 'Draft', published: false },
    { wardId: 1, date: addDays(today, 5), presiding: 'Next', published: true },
    { wardId: 1, date: addDays(today, 30), presiding: 'Far ahead', published: true },
  ])
  expect((await json('GET /api/sacrament'))?.presiding).toBe('Next')
})
