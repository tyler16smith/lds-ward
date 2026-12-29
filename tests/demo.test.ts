import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ApiKey } from '../shared/contract.ts'
import type { Request, Response } from '../src/lib/apiTypes.ts'
import { createDemoWard, DEMO_TYPE } from '../src/lib/demoWard.ts'

// 11 PM in Utah, when a real list can't go out.
beforeEach(() => void vi.useFakeTimers({ now: new Date('2027-03-10T06:00:00Z') }))
afterEach(() => void vi.useRealTimers())

const body = 'Hi {first name}, choose a time here: {link}'

function start() {
  const ward = createDemoWard({ origin: 'https://example.com' })
  const call = <K extends ApiKey>(key: K, request: Request<K>) => ward.answer(key, request as object) as Promise<Response<K>>
  const people = () => call('GET /api/portal/outreach/people', {} as Request<'GET /api/portal/outreach/people'>)

  async function send(memberIds: number[], typeId: number | null = 1) {
    const { id } = await call('POST /api/portal/outreach', {
      body: { requestKey: crypto.randomUUID(), body, typeId, audience: 'Everyone', memberIds, repeat: null },
    })
    for (let waiting = 1; waiting > 0; ) {
      const sending = call('POST /api/portal/outreach/:id/continue', { id })
      await vi.advanceTimersByTimeAsync(2000)
      waiting = (await sending).waiting
    }
    return id
  }
  const invites = () => ward.state().texts.flatMap((t) => /\/b\/(\w+)$/.exec(ward.pageFor(/\S+\/s\/\w+/.exec(t.body)?.[0] ?? ''))?.[1] ?? [])
  const token = () => invites().at(-1)!
  async function book() {
    const { times } = await call('GET /api/appointments/slots', { query: { type: DEMO_TYPE } })
    // Far enough away for a reminder the day before.
    const { startsAt } = times[30]
    return call('POST /api/invite/:token', { token: token(), body: { leaderId: null, startsAt, notes: null } })
  }
  return { ward, call, people, send, token, book }
}

it('goes from a list to a booking, a reminder and a second list', async () => {
  const { ward, call, people, send, token, book } = start()
  expect(ward.state().step).toBe('send')
  const everyone = (await people()).people
  const id = await send(everyone.map((p) => p.id))

  // The same words as a real first text.
  expect(ward.state().texts[0].body).toMatch(/^Sample Ward Exec Sec: Hi Abby, .* - \S+ \w\. Save this number as Sample Ward Executive Secretary\. Reply STOP to opt out\.$/)
  expect(ward.state().step).toBe('open')
  await call('GET /api/invite/:token', { token: token() })
  expect(ward.state().step).toBe('book')

  await book()
  expect(ward.state()).toMatchObject({ step: 'booked', reminder: 'day' })
  await vi.advanceTimersByTimeAsync(2000)
  expect(ward.state().texts.at(-1)!.body).toMatch(/^Sample Ward Exec Sec: You're booked for /)

  await vi.advanceTimersByTimeAsync(60_000)
  const { recipients } = await call('GET /api/portal/outreach/:id', { id })
  expect(recipients[0]).toMatchObject({ name: 'Abby Carter', booked: true, outcome: 'delivered' })
  expect(recipients.filter((r) => r.booked).length).toBeGreaterThan(3)
  expect(recipients.some((r) => r.replied)).toBe(true)
  const left = recipients.filter((r) => !r.booked)
  expect(left.length).toBeGreaterThan(3)

  ward.skipToReminder()
  await vi.advanceTimersByTimeAsync(2000)
  expect(ward.state()).toMatchObject({ step: 'reminded', skips: 1 })
  expect(ward.state().texts.at(-1)!.body).toMatch(/^Sample Ward Exec Sec: Reminder: your appointment is /)

  // The phone becomes someone who's on the new list.
  await send(left.map((r) => r.memberId))
  expect(ward.state().step).toBe('done')
  expect(left.map((r) => r.memberId)).toContain(ward.state().owner.id)
})

it('never texts someone who can’t be texted', async () => {
  const { people, call, send } = start()
  const everyone = (await people()).people
  const blocked = everyone.filter((p) => p.blocked)
  expect(blocked).toHaveLength(2)
  const id = await send(everyone.map((p) => p.id))
  const { recipients } = await call('GET /api/portal/outreach/:id', { id })
  for (const { id } of blocked) expect(recipients.map((r) => r.memberId)).not.toContain(id)
})

it('moves and cancels, and won’t book a time twice', async () => {
  const { ward, call, people, send, book } = start()
  await send((await people()).people.map((p) => p.id))
  const { manageToken: token, startsAt } = await book()
  await expect(book()).rejects.toMatchObject({ status: 409 })
  const { times } = await call('GET /api/appointments/slots', { query: { type: DEMO_TYPE } })
  const next = times.find((t) => t.startsAt > startsAt)!
  await call('PUT /api/appointments/manage/:token', { token, body: { leaderId: null, startsAt: next.startsAt } })
  expect((await call('GET /api/appointments/manage/:token', { token })).startsAt).toBe(next.startsAt)
  await call('DELETE /api/appointments/manage/:token', { token })
  await vi.advanceTimersByTimeAsync(2000)
  expect(ward.state().texts.at(-1)!.body).toMatch(/is canceled\. Rebook: /)
})

it('answers nothing else, instead of asking the real server', async () => {
  const { call } = start()
  await expect(call('GET /api/wards', {} as Request<'GET /api/wards'>)).rejects.toMatchObject({ status: 404 })
})

it('repeats on the date chosen, and can change it', async () => {
  const { call } = start()
  const repeat = { months: 3 as const, week: null, nextOn: '2027-04-15', audience: 'Everyone', who: 'all', changed: [], notBooked: null, withinDays: 0 }
  await call('POST /api/portal/outreach', {
    body: { requestKey: crypto.randomUUID(), body, typeId: 1, audience: 'Everyone', memberIds: [1], repeat },
  })
  const saved = async () => (await call('GET /api/portal/outreach', {} as Request<'GET /api/portal/outreach'>)).repeats[0]
  const { id, nextOn, afterNext } = await saved()
  expect([nextOn, afterNext]).toEqual(['2027-04-15', '2027-07-15'])
  await call('PUT /api/portal/outreach/repeats/:id', { id, body: { ...repeat, body, typeId: 1, months: 1, week: 1, nextOn: '2027-05-02', was: nextOn } })
  expect(await saved()).toMatchObject({ months: 1, week: 1, nextOn: '2027-05-02', afterNext: '2027-06-06' })
})

it('stops a list’s links when a leader turns them off', async () => {
  const { call, people, send, token } = start()
  const id = await send((await people()).people.map((p) => p.id))
  await call('GET /api/invite/:token', { token: token() })
  await call('DELETE /api/portal/outreach/:id/links', { id })
  await expect(call('GET /api/invite/:token', { token: token() })).rejects.toMatchObject({ status: 404 })
  expect((await call('GET /api/portal/outreach/:id', { id })).linksOff).toBe(true)
})
