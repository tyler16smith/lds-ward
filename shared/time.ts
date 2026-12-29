/** The ward's clock. Events, "today" and appointments all use Mountain Time. */
export const WARD_TIME_ZONE = 'America/Denver'

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: WARD_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

function wardParts(instant: Date) {
  const out: Record<string, string> = {}
  for (const { type, value } of parts.formatToParts(instant)) out[type] = value
  return out
}

/** Today's date in Provo as YYYY-MM-DD, wherever the browser or server is. */
export function wardToday(now = new Date()) {
  const p = wardParts(now)
  return `${p.year}-${p.month}-${p.day}`
}

/** The Mountain Time date (YYYY-MM-DD) of an instant. */
export const wardDate = (instant: Date) => wardToday(instant)

const spoken = new Intl.DateTimeFormat('en-US', {
  timeZone: WARD_TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const spokenClock = new Intl.DateTimeFormat('en-US', { timeZone: WARD_TIME_ZONE, hour: 'numeric', minute: '2-digit' })

// Newer versions of Node and browsers put a special space before AM and PM. One of those makes a
// text cost more than twice as much, because texts with unusual characters hold fewer of them.
const plainSpaces = (text: string) => text.replace(/[\u202f\u00a0]/g, ' ')

/** "1:30 PM" in Mountain Time. */
export const sayTime = (instant: Date) => plainSpaces(spokenClock.format(instant))

/** "Sun, Jan 10" in Mountain Time. */
export const sayDate = (instant: Date) => plainSpaces(spoken.format(instant))

/** "Sun, Jan 10 at 1:30 PM" in Mountain Time. */
export const sayWhen = (instant: Date) => `${sayDate(instant)} at ${sayTime(instant)}`

/** The Mountain Time clock time (HH:MM) of an instant. */
export function wardTime(instant: Date) {
  const p = wardParts(instant)
  return `${p.hour}:${p.minute}`
}

// Calendar dates are plain YYYY-MM-DD strings, which sort and compare correctly.
// They only become Date objects here, always in UTC, so no time zone can shift the day.
const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`)

export const addDays = (iso: string, days: number) =>
  new Date(toUtc(iso).getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

/** The same day of the month, or the month's last day if it's shorter. */
export function addMonths(iso: string, months: number) {
  const [year, month, day] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))).toISOString().slice(0, 10)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / (24 * 60 * 60 * 1000))

/** 0 is Sunday. */
export const weekday = (iso: string) => toUtc(iso).getUTCDay()

function offsetMs(instant: Date) {
  const p = wardParts(instant)
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000
}

/** The instant a Mountain Time date (YYYY-MM-DD) and time (HH:MM) happens. */
export function wardInstant(date: string, time: string) {
  const [y, m, d] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)
  const wall = Date.UTC(y, m - 1, d, hour, minute)
  const guess = new Date(wall - offsetMs(new Date(wall)))
  // A second pass settles times close to a daylight saving change.
  return new Date(wall - offsetMs(guess))
}
