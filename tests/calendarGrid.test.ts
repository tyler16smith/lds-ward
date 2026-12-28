import { beforeEach, describe, expect, it } from 'vitest'
import {
  clickSlot,
  drawSlot,
  layOut,
  moveSlot,
  resizeSlot,
  shiftView,
  shortTitle,
  slotOf,
  slotTimes,
  viewDays,
  viewTitle,
} from '../src/lib/calendarGrid.ts'
import { formatSpan } from '../src/lib/dates.ts'
import { call, json, leader, resetDatabase } from './helpers.ts'

const date = '2027-01-06'
const at = (minute: number | null, day = date) => ({ date: day, minute })

describe('drawing and dragging on the calendar', () => {
  it('makes an hour from a click', () => {
    expect(clickSlot(at(18 * 60 + 50))).toEqual({ date, start: 18 * 60 + 30, end: 19 * 60 + 30 })
    expect(clickSlot(at(23 * 60 + 55))).toEqual({ date, start: 23 * 60, end: 24 * 60 })
    expect(clickSlot({ date })).toEqual({ date, start: null, end: null })
  })

  it('draws in either direction, on quarter hours', () => {
    const slot = { date, start: 600, end: 675 }
    expect(drawSlot(at(605), at(670))).toEqual(slot)
    expect(drawSlot(at(670), at(605))).toEqual(slot)
    expect(drawSlot(at(605), at(670, '2027-01-09'))).toEqual(slot)
  })

  it('moves an event without changing its length', () => {
    const slot = { date, start: 600, end: 690 }
    expect(moveSlot(slot, at(630), at(752, '2027-01-08'))).toEqual({ date: '2027-01-08', start: 720, end: 810 })
    expect(moveSlot(slot, at(630), at(1440))).toEqual({ date, start: 1350, end: 1440 })
    // Month view changes only the day.
    expect(moveSlot(slot, { date }, { date: '2027-01-08' })).toEqual({ ...slot, date: '2027-01-08' })
    // To and from the row for events with no time.
    expect(moveSlot(slot, at(630), at(null))).toEqual({ date, start: null, end: null })
    expect(moveSlot({ date, start: null, end: null }, at(null), at(600))).toEqual({ date, start: 600, end: null })
  })

  it('never makes an event end before it starts, or after its day', () => {
    const slot = { date, start: 600, end: 690 }
    expect(resizeSlot(slot, at(100)).end).toBe(615)
    expect(slotTimes(resizeSlot(slot, at(1440)))).toEqual({ date, startTime: '10:00', endTime: '23:59' })
    expect(slotOf({ date, startTime: '10:00:00', endTime: null })).toEqual({ date, start: 600, end: null })
  })

  it('puts overlapping events side by side, and only those', () => {
    const boxes = layOut([
      { id: 'a', start: 600, end: 720 },
      { id: 'b', start: 630, end: 660 },
      { id: 'c', start: 660, end: 720 },
      { id: 'd', start: 720, end: 780 },
    ])
    expect(boxes.map((b) => [b.item.id, b.column, b.columns])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 1, 2],
      ['d', 0, 1],
    ])
  })
})

describe('calendar views', () => {
  it('shows the right days', () => {
    expect(viewDays('day', date)).toEqual([date])
    expect(viewDays('3days', date)).toEqual([date, '2027-01-07', '2027-01-08'])
    expect([viewDays('week', date)[0], viewDays('week', date).length]).toEqual(['2027-01-03', 7])
    const month = viewDays('month', date)
    expect([month[0], month.at(-1), month.length]).toEqual(['2026-12-27', '2027-02-06', 42])
  })

  it('moves by what it shows', () => {
    expect(shiftView('3days', date, 1)).toBe('2027-01-09')
    expect(shiftView('week', date, -1)).toBe('2026-12-30')
    expect(shiftView('month', '2027-01-31', 1)).toBe('2027-02-01')
  })

  it('names what it shows', () => {
    expect(viewTitle('month', date)).toBe('January 2027')
    expect(viewTitle('week', date)).toBe('January 2027')
    expect(viewTitle('week', '2027-02-01')).toBe('Jan – Feb 2027')
    expect(viewTitle('week', '2026-12-30')).toBe('Dec 2026 – Jan 2027')
  })

  it('has a shorter name for phones', () => {
    expect(shortTitle('month', date, date)).toBe('January')
    expect(shortTitle('day', date, '2026-12-24')).toBe('Jan 2027')
    // Named for the first day shown.
    expect(shortTitle('week', '2027-01-01', date)).toBe('Dec 2026')
  })

  it('says when something starts and ends', () => {
    expect(formatSpan('19:00:00', '21:00:00')).toBe('7:00 to 9:00 PM')
    expect(formatSpan('11:00', '12:30')).toBe('11:00 AM to 12:30 PM')
    expect(formatSpan('19:00', null)).toBe('7:00 PM')
    expect(formatSpan(null, null)).toBe('Time TBD')
  })
})

describe('event end times', () => {
  beforeEach(resetDatabase)

  it('must come after the start, including when only one of them changes', async () => {
    const { cookie } = await leader('bishopric')
    const add = (startTime: string | null, endTime: string | null) =>
      call('POST', '/api/portal/events', { cookie, body: { date, title: 'Games', startTime, endTime } })
    expect((await add('19:00', '19:00')).status).toBe(400)
    expect((await add(null, '19:00')).status).toBe(400)
    const { id } = (await (await add('19:00', '21:00')).json()) as { id: number }

    const change = async (body: object) => (await call('PUT', `/api/portal/events/${id}`, { cookie, body })).status
    expect(await change({ startTime: '21:30' })).toBe(400)
    expect(await change({ startTime: null })).toBe(400)
    expect(await change({ startTime: null, endTime: null })).toBe(200)
    expect(await change({ date: '2027-01-08', startTime: '10:00', endTime: '11:00' })).toBe(200)
    expect(await json('GET /api/events')).toMatchObject([{ date: '2027-01-08', startTime: '10:00:00', endTime: '11:00:00' }])
  })
})
