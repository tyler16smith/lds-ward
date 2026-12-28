import { addDays, formatDate, monthGrid, shiftMonth, weekday, type WardEvent } from './dates.ts'

// The calendar's arithmetic: which days a view shows, and where an event lands when it's drawn or dragged.
// Times here are minutes after midnight, Mountain Time.

export const VIEWS = [
  { value: 'day', label: 'Day' },
  { value: '3days', label: '3 days' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const
export type CalendarView = (typeof VIEWS)[number]['value']

export const DAY_MINUTES = 24 * 60
/** Drawing and dragging land on quarter hours. */
const STEP = 15
/** How long an event looks when nobody said when it ends, and how long a click makes one. */
const USUAL_MINUTES = 60

/** Where an event sits. No start means the time isn't known yet. */
export type Slot = { date: string; start: number | null; end: number | null }
/** Somewhere on the calendar. A null minute is the row for events with no time. Month view has no minutes at all. */
export type Spot = { date: string; minute?: number | null }

export function toMinutes(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return hour * 60 + minute
}

/** "HH:MM". Midnight at the end of the day becomes 23:59, because events stay on one day. */
export function toTime(minutes: number) {
  const m = Math.min(minutes, DAY_MINUTES - 1)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

export const slotOf = (event: Pick<WardEvent, 'date' | 'startTime' | 'endTime'>): Slot => ({
  date: event.date,
  start: event.startTime ? toMinutes(event.startTime) : null,
  end: event.endTime ? toMinutes(event.endTime) : null,
})

export const slotTimes = ({ date, start, end }: Slot) => ({
  date,
  startTime: start === null ? null : toTime(start),
  endTime: end === null ? null : toTime(end),
})

/** Where an event's box ends, even if nobody said when the event does. */
export const shownEnd = (start: number, end: number | null) => end ?? Math.min(start + USUAL_MINUTES, DAY_MINUTES)

const down = (minute: number, step = STEP) => Math.floor(minute / step) * step
const up = (minute: number) => Math.ceil(minute / STEP) * STEP
const near = (minute: number) => Math.round(minute / STEP) * STEP
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

/** A click: an hour from the half hour under the pointer. */
export function clickSlot({ date, minute }: Spot): Slot {
  if (minute == null) return { date, start: null, end: null }
  const start = clamp(down(minute, 30), 0, DAY_MINUTES - USUAL_MINUTES)
  return { date, start, end: start + USUAL_MINUTES }
}

/** Drawn from one time to another, in either direction. It stays on the day where it began. */
export function drawSlot(from: Spot, to: Spot): Slot {
  if (from.minute == null) return clickSlot(from)
  const other = to.minute ?? 0
  const start = clamp(down(Math.min(from.minute, other)), 0, DAY_MINUTES - STEP)
  const end = clamp(up(Math.max(from.minute, other)), start + STEP, DAY_MINUTES)
  return { date: from.date, start, end }
}

/** Dragged somewhere else. It keeps its length, and stays under the pointer where it was picked up. */
export function moveSlot(slot: Slot, from: Spot, to: Spot): Slot {
  if (to.minute === undefined) return { ...slot, date: to.date }
  if (to.minute === null) return { date: to.date, start: null, end: null }
  const grabbed = slot.start === null || from.minute == null ? 0 : from.minute - slot.start
  const length = slot.start === null || slot.end === null ? null : slot.end - slot.start
  const start = clamp(near(to.minute - grabbed), 0, DAY_MINUTES - (length ?? USUAL_MINUTES))
  return { date: to.date, start, end: length === null ? null : start + length }
}

/** Its bottom edge pulled up or down. */
export function resizeSlot(slot: Slot, to: Spot): Slot {
  if (slot.start === null) return slot
  return { ...slot, end: clamp(near(to.minute ?? 0), slot.start + STEP, DAY_MINUTES) }
}

export const sameSlot = (a: Slot, b: Slot) => a.date === b.date && a.start === b.start && a.end === b.end

/** Short events still need room for their title, so boxes are never laid out shorter than this. */
export const SHORTEST = 25

/** Puts a day's overlapping events side by side. `column` counts from 0, out of `columns`. */
export function layOut<T extends { start: number; end: number }>(items: T[]) {
  const bottom = (item: T) => Math.max(item.end, item.start + SHORTEST)
  const sorted = [...items].sort((a, b) => a.start - b.start || bottom(b) - bottom(a))
  const placed: { item: T; column: number; columns: number }[] = []
  let group: typeof placed = []
  /** When each column of the group is free again. */
  let free: number[] = []
  const finish = () => {
    for (const box of group) box.columns = free.length
    placed.push(...group)
    group = []
    free = []
  }
  for (const item of sorted) {
    if (free.every((end) => end <= item.start)) finish()
    const open = free.findIndex((end) => end <= item.start)
    const column = open === -1 ? free.length : open
    free[column] = bottom(item)
    group.push({ item, column, columns: 1 })
  }
  finish()
  return placed
}

const run = (first: string, count: number) => Array.from({ length: count }, (_, i) => addDays(first, i))

/** The days a view shows. A month includes the ends of the months beside it, in whole weeks. */
export function viewDays(view: CalendarView, date: string) {
  if (view === 'day') return [date]
  if (view === '3days') return run(date, 3)
  const month = date.slice(0, 7)
  if (view === 'month') {
    const cells = monthGrid(month).length
    const first = `${month}-01`
    return run(addDays(first, -weekday(first)), Math.ceil(cells / 7) * 7)
  }
  return run(addDays(date, -weekday(date)), 7)
}

/** The date to show after pressing next (1) or previous (-1). */
export function shiftView(view: CalendarView, date: string, by: 1 | -1) {
  if (view === 'month') return `${shiftMonth(date.slice(0, 7), by)}-01`
  return addDays(date, by * { day: 1, '3days': 3, week: 7 }[view])
}

/** For phones, where the days are right below: "January", or "Jan 2027" in another year. */
export function shortTitle(view: CalendarView, date: string, today: string) {
  const first = view === 'month' ? date : viewDays(view, date)[0]
  const thisYear = first.slice(0, 4) === today.slice(0, 4)
  return formatDate(first, {
    weekday: undefined,
    day: undefined,
    month: thisYear ? 'long' : 'short',
    year: thisYear ? undefined : 'numeric',
  })
}

/** "January 2027", "Dec 2026 – Jan 2027", or one day in full. */
export function viewTitle(view: CalendarView, date: string) {
  if (view === 'day') return formatDate(date, { year: 'numeric' })
  const monthOf = (day: string, month: 'long' | 'short', year = true) =>
    formatDate(day, { weekday: undefined, day: undefined, month, year: year ? 'numeric' : undefined })
  if (view === 'month') return monthOf(date, 'long')
  const days = viewDays(view, date)
  const [first, last] = [days[0], days[days.length - 1]]
  if (first.slice(0, 7) === last.slice(0, 7)) return monthOf(first, 'long')
  return `${monthOf(first, 'short', first.slice(0, 4) !== last.slice(0, 4))} – ${monthOf(last, 'short')}`
}
