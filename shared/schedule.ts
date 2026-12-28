import { addDays, wardInstant, wardToday, weekday } from './time.ts'

/** Members can't book closer than this, so leaders have warning. */
export const NOTICE_HOURS = 12
/** How far ahead members can book. Twilio schedules reminders at most 35 days ahead, so keep this under that. */
export const DAYS_AHEAD = 28

const MINUTE = 60 * 1000

type Span = { from: number; to: number }

export type LeaderSchedule = {
  id: number
  breakMinutes: number
  /** Clock times are HH:MM or HH:MM:SS in Mountain Time. */
  hours: { weekday: number; starts: string; ends: string }[]
  changes: { date: string; kind: 'closed' | 'extra'; starts: string | null; ends: string | null }[]
  /** Their appointments. The break goes on both sides of these. */
  busy: { startsAt: Date; endsAt: Date }[]
  /** Busy on their own calendar. */
  away: { startsAt: Date; endsAt: Date }[]
}

export type OpenTime = { leaderId: number; startsAt: Date; endsAt: Date }

const minutes = (clock: string) => {
  const [hour, minute] = clock.split(':').map(Number)
  return hour * 60 + minute
}
const clock = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`

function merge(spans: Span[]) {
  const out: Span[] = []
  for (const span of spans.filter((s) => s.from < s.to).sort((a, b) => a.from - b.from)) {
    const last = out.at(-1)
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to)
    else out.push({ ...span })
  }
  return out
}

const without = (spans: Span[], cut: Span) =>
  spans
    .flatMap(({ from, to }) => [
      { from, to: Math.min(to, cut.from) },
      { from: Math.max(from, cut.to), to },
    ])
    .filter((s) => s.from < s.to)

/** One date's hours, in minutes after midnight. Closed always wins, so nobody is booked while a leader is away. */
function spansFor(leader: LeaderSchedule, date: string) {
  const toSpan = (s: { starts: string | null; ends: string | null }): Span => ({
    from: s.starts ? minutes(s.starts) : 0,
    to: s.ends ? minutes(s.ends) : 24 * 60,
  })
  const day = weekday(date)
  const changes = leader.changes.filter((c) => c.date === date)
  const open = merge([
    ...leader.hours.filter((h) => h.weekday === day).map(toSpan),
    ...changes.filter((c) => c.kind === 'extra').map(toSpan),
  ])
  return changes.filter((c) => c.kind === 'closed').map(toSpan).reduce(without, open)
}

/** Every time a member could book, in order. `from` and `to` are dates, and both are included. */
export function openTimes({
  length,
  leaders,
  from,
  to,
  now = new Date(),
}: {
  /** Minutes the appointment takes. */
  length: number
  leaders: LeaderSchedule[]
  from: string
  to: string
  now?: Date
}): OpenTime[] {
  const earliest = now.getTime() + NOTICE_HOURS * 60 * MINUTE
  const lastDay = addDays(wardToday(now), DAYS_AHEAD)
  const out: OpenTime[] = []
  for (let date = from; date <= to && date <= lastDay; date = addDays(date, 1)) {
    for (const leader of leaders) {
      const rest = leader.breakMinutes * MINUTE
      for (const span of spansFor(leader, date)) {
        for (let at = span.from; at + length <= span.to; at += length + leader.breakMinutes) {
          const startsAt = wardInstant(date, clock(at))
          const endsAt = new Date(startsAt.getTime() + length * MINUTE)
          const overlaps = (gap: number) => (b: { startsAt: Date; endsAt: Date }) =>
            startsAt.getTime() < b.endsAt.getTime() + gap && endsAt.getTime() + gap > b.startsAt.getTime()
          const taken = leader.busy.some(overlaps(rest)) || leader.away.some(overlaps(0))
          if (!taken && startsAt.getTime() >= earliest) out.push({ leaderId: leader.id, startsAt, endsAt })
        }
      }
    }
  }
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}
