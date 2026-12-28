import { describe, expect, it } from 'vitest'
import { openTimes, type LeaderSchedule } from '../shared/schedule.ts'
import { wardDate, wardInstant, wardTime } from '../shared/time.ts'

const SUNDAY = '2027-01-10'
const now = wardInstant('2027-01-04', '12:00')
const bishop: LeaderSchedule = {
  id: 1,
  breakMinutes: 0,
  hours: [{ weekday: 0, starts: '13:00:00', ends: '15:00:00' }],
  changes: [],
  busy: [],
  away: [],
}

const find = (leader: Partial<LeaderSchedule>, options: Partial<Parameters<typeof openTimes>[0]> = {}) =>
  openTimes({ length: 30, leaders: [{ ...bishop, ...leader }], from: SUNDAY, to: SUNDAY, now, ...options })
const clocks = (...args: Parameters<typeof find>) => find(...args).map((t) => wardTime(t.startsAt))
const between = (starts: string, ends: string) => ({
  startsAt: wardInstant(SUNDAY, starts),
  endsAt: wardInstant(SUNDAY, ends),
})

describe('open times', () => {
  it('fill the hours, stepping by the length and the break', () => {
    expect(clocks({})).toEqual(['13:00', '13:30', '14:00', '14:30'])
    expect(clocks({ breakMinutes: 10 })).toEqual(['13:00', '13:40', '14:20'])
    expect(clocks({}, { length: 45 })).toEqual(['13:00', '13:45'])
    expect(clocks({}, { from: '2027-01-11', to: '2027-01-16' })).toEqual([])
  })

  it('leave out times they’re busy on their own calendar, with no break added', () => {
    expect(clocks({ breakMinutes: 10, away: [between('13:30', '13:40')] })).toEqual(['13:00', '13:40', '14:20'])
  })

  it('leave out busy times, with the break on both sides', () => {
    expect(clocks({ busy: [between('13:30', '14:00')] })).toEqual(['13:00', '14:00', '14:30'])
    expect(clocks({ breakMinutes: 10, busy: [between('13:40', '14:10')] })).toEqual(['13:00', '14:20'])
    expect(clocks({ breakMinutes: 10, busy: [between('13:35', '14:15')] })).toEqual([])
  })

  it('follow changes for a date, and closed always wins', () => {
    const change = (kind: 'closed' | 'extra', starts: string | null, ends: string | null) => ({ date: SUNDAY, kind, starts, ends })
    expect(clocks({ changes: [change('closed', null, null)] })).toEqual([])
    expect(clocks({ changes: [change('closed', '13:30', '14:30')] })).toEqual(['13:00', '14:30'])
    expect(clocks({ changes: [change('extra', '19:00', '20:00')] }).slice(-2)).toEqual(['19:00', '19:30'])
    expect(clocks({ changes: [change('extra', '19:00', '20:00'), change('closed', null, null)] })).toEqual([])
  })

  it('offer each time once when hours overlap or touch', () => {
    const hours = [
      { weekday: 0, starts: '13:00', ends: '14:00' },
      { weekday: 0, starts: '13:30', ends: '14:30' },
      { weekday: 0, starts: '14:30', ends: '15:00' },
    ]
    expect(clocks({ hours })).toEqual(['13:00', '13:30', '14:00', '14:30'])
  })

  it('need 12 hours of notice and stop 28 days ahead', () => {
    expect(clocks({}, { now: wardInstant(SUNDAY, '01:45') })).toEqual(['14:00', '14:30'])
    const days = new Set(find({}, { to: '2027-12-31' }).map((t) => wardDate(t.startsAt)))
    expect([...days]).toEqual(['2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31'])
  })

  it('keep the same clock time across a daylight saving change', () => {
    const times = find({}, { from: '2027-03-07', to: '2027-03-14', now: wardInstant('2027-03-01', '12:00') })
    expect(times.filter((t) => wardTime(t.startsAt) === '13:00').map((t) => t.startsAt.toISOString())).toEqual([
      '2027-03-07T20:00:00.000Z',
      '2027-03-14T19:00:00.000Z',
    ])
  })
})
