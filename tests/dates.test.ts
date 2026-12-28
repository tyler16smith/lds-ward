import { describe, expect, it } from 'vitest'
import { winter2027Events } from '../server/calendar-seed.ts'
import { wardInstant, wardToday } from '../shared/time.ts'
import {
  eventIcs,
  formatTime,
  monthGrid,
  relativeLabel,
  shiftMonth,
  upcomingEvents,
  weekday,
  type WardEvent,
} from '../src/lib/dates.ts'

let nextId = 1
const event = (date: string, startTime: string | null = null, extra: Partial<WardEvent> = {}): WardEvent => ({
  id: nextId++,
  date,
  startTime,
  endTime: null,
  title: `${date} ${startTime}`,
  location: null,
  locationPrivate: false,
  description: null,
  organization: null,
  ...extra,
})

describe('Mountain Time', () => {
  it('decides what day it is in Provo, not in UTC', () => {
    expect(wardToday(new Date('2027-01-02T05:00:00Z'))).toBe('2027-01-01')
    expect(relativeLabel('2027-01-01', new Date('2027-01-02T05:00:00Z'))).toBe('Today')
  })

  it('handles daylight saving on both sides', () => {
    expect(wardInstant('2027-01-10', '19:00').toISOString()).toBe('2027-01-11T02:00:00.000Z')
    expect(wardInstant('2027-06-10', '19:00:00').toISOString()).toBe('2027-06-11T01:00:00.000Z')
    expect(wardInstant('2027-03-14', '01:30').toISOString()).toBe('2027-03-14T08:30:00.000Z')
    expect(wardInstant('2027-03-14', '03:30').toISOString()).toBe('2027-03-14T09:30:00.000Z')
  })
})

describe('the agenda', () => {
  it('sorts by real time, with unknown times last', () => {
    const rows = ['19:00:00', null, '10:20:00', '08:30:00'].map((t) => event('2027-01-05', t))
    const order = upcomingEvents(rows, new Date('2027-01-05T18:00:00Z')).map((e) => e.startTime)
    expect(order).toEqual(['08:30:00', '10:20:00', '19:00:00', null])
  })

  it('lays out months', () => {
    const march = monthGrid('2027-03')
    expect(march.indexOf('2027-03-01')).toBe(1)
    expect(march.filter(Boolean)).toHaveLength(31)
    expect([shiftMonth('2027-01', -1), shiftMonth('2027-12', 1)]).toEqual(['2026-12', '2028-01'])
  })

  it('formats times', () => {
    expect(['00:05:00', '10:20', '12:45', '19:00:00', null].map(formatTime)).toEqual([
      '12:05 AM',
      '10:20 AM',
      '12:45 PM',
      '7:00 PM',
      'Time TBD',
    ])
  })
})

describe('calendar files', () => {
  it('use the real start time and escape text', () => {
    const file = eventIcs(event('2027-06-10', '19:00:00', { id: 7, title: 'Games, food; fun', description: 'One\nTwo' }))
    expect(file).toContain('UID:event-7@ysa-172nd-ward\r\n')
    expect(file).toContain('DTSTART:20270611T010000Z\r\nDURATION:PT1H\r\n')
    expect(file).toContain('SUMMARY:Games\\, food\\; fun\r\n')
    expect(file).toContain('DESCRIPTION:One\\nTwo\r\n')
  })

  it('make an all-day event when the time isn’t set, and keep lines short', () => {
    const file = eventIcs(event('2027-06-10', null, { title: 'é'.repeat(100) }))
    expect(file).toContain('DTSTART;VALUE=DATE:20270610\r\n')
    for (const line of file.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
  })
})

it('has conference and sacrament meetings on the right days', () => {
  const on = (title: string) => winter2027Events.find((e) => e.title.startsWith(title))!.date
  expect(weekday(on('General Conference (Saturday)'))).toBe(6)
  expect(weekday(on('General Conference (Sunday)'))).toBe(0)
  for (const e of winter2027Events) if (/sacrament meeting/i.test(e.title)) expect(weekday(e.date), e.title).toBe(0)
})
