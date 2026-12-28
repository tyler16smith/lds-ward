import type { Json, WardEvent as WardEventRow } from '../../shared/contract.ts'
import { icsFile, wardEventLines } from '../../shared/ics.ts'
import { addDays, WARD_TIME_ZONE, wardTime, wardToday, weekday } from '../../shared/time.ts'

export { addDays, weekday }

/** In the order weekday() counts them. */
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export type WardEvent = Json<WardEventRow>

// Calendar dates are plain YYYY-MM-DD strings, which sort and compare correctly.
// They only become Date objects here, always in UTC, so no time zone can shift the day.
const DAY_MS = 24 * 60 * 60 * 1000
const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const toIso = (date: Date) => date.toISOString().slice(0, 10)


export function formatDate(iso: string, options: Intl.DateTimeFormatOptions = {}) {
  return toUtc(iso).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...options,
    timeZone: 'UTC',
  })
}

/** "19:00:00" becomes "7:00 PM". */
export function formatTime(time: string | null) {
  if (!time) return 'Time TBD'
  const [hour, minute] = time.split(':')
  return `${+hour % 12 || 12}:${minute} ${+hour < 12 ? 'AM' : 'PM'}`
}

/** "7:00 PM", or "7:00 to 9:00 PM" when we know the end. */
export function formatSpan(start: string | null, end: string | null) {
  if (!start || !end) return formatTime(start)
  const [from, to] = [formatTime(start), formatTime(end)]
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} to ${to}`
}

/** An exact moment, such as an appointment, shown in Mountain Time. */
export function formatInstant(iso: string) {
  return new Date(iso).toLocaleString('en-US', {
    timeZone: WARD_TIME_ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** An exact moment in as few characters as possible: "1:30 PM" today, "12/11" before that. */
export function formatShort(iso: string, now = new Date()) {
  const day = wardToday(new Date(iso))
  return day === wardToday(now) ? formatClock(iso) : formatDate(day, { weekday: undefined, month: 'numeric' })
}

/** An exact moment's clock time in Mountain Time, like "1:30 PM". */
export const formatClock = (iso: string) => formatTime(wardTime(new Date(iso)))

/** Birthdays are typed by hand, so anything that isn't a full date is shown as it is. */
export function formatBirthday(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? formatDate(value, { weekday: undefined, month: 'long' })
    : value
}

export function relativeLabel(iso: string, now = new Date()) {
  const days = Math.round((toUtc(iso).getTime() - toUtc(wardToday(now)).getTime()) / DAY_MS)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days > 1 && days < 7) return formatDate(iso, { weekday: 'long', month: undefined, day: undefined })
  return formatDate(iso)
}

export function upcomingEvents(events: WardEvent[], now = new Date()) {
  const today = wardToday(now)
  // Events with no time yet go last on their day.
  const key = (e: WardEvent) => `${e.date} ${e.startTime ?? '99'}`
  return events.filter((e) => e.date >= today).sort((a, b) => key(a).localeCompare(key(b)))
}

/** The days of a month ("2027-03"), with nulls so the first falls under its weekday. */
export function monthGrid(month: string) {
  const first = `${month}-01`
  const days: (string | null)[] = Array.from({ length: weekday(first) }, () => null)
  for (let day = first; day.startsWith(month); day = addDays(day, 1)) days.push(day)
  return days
}

export function shiftMonth(month: string, by: number) {
  const [year, m] = month.split('-').map(Number)
  return toIso(new Date(Date.UTC(year, m - 1 + by, 1))).slice(0, 7)
}

export function mapsUrl(location: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`
}

/** A calendar file for one event. */
export const eventIcs = (event: WardEvent, now = new Date()) => icsFile([wardEventLines(event, now)])

export const eventIcsUrl = (event: WardEvent) =>
  `data:text/calendar;charset=utf-8,${encodeURIComponent(eventIcs(event))}`
