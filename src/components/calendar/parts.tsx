import type { Slot } from '../../lib/calendarGrid'
import { formatDate, formatSpan, formatTime, type WardEvent } from '../../lib/dates'
import { orgColor } from '../../lib/orgColor'
import { Button } from '../ui'

export type GridProps = {
  days: string[]
  events: WardEvent[]
  loading: boolean
  /** The new event being filled in, so it stays on the calendar meanwhile. */
  draft?: Slot | null
  /** Leave these two out for a calendar that can't be changed. */
  onDraw?: (slot: Slot) => void
  onMove?: (event: WardEvent, slot: Slot) => void
  onOpen: (event: WardEvent) => void
  /** Someone chose a day to look at on its own. */
  onDay: (day: string) => void
}

/** What a screen reader says for an event. */
// oxlint-disable-next-line react/only-export-components
export const eventLabel = (event: WardEvent) =>
  [
    event.title,
    formatDate(event.date),
    formatSpan(event.startTime, event.endTime),
    event.location && `${event.location}${event.locationPrivate ? ' (hidden from public)' : ''}`,
    event.organization,
  ]
    .filter(Boolean)
    .join(', ')

/** An event on one line. With a time it's a dot and text, and without one it's filled in. No event means a new one. */
export function EventChip({
  event,
  faded = false,
  onOpen,
}: {
  event?: WardEvent
  faded?: boolean
  /** Leave it out for a copy that only shows where something would land. */
  onOpen?: (event: WardEvent) => void
}) {
  const color = orgColor(event ? event.organization : 'Bishopric')
  const timed = event?.startTime
  const look = `flex h-5 w-full min-w-0 items-center gap-1 rounded px-1 text-left text-xs ${
    timed ? 'text-ink hover:bg-subtle' : `font-semibold text-white ${color}`
  } ${faded ? 'opacity-40' : ''}`
  const content = (
    <>
      {timed && <span aria-hidden className={`hidden size-2 shrink-0 rounded-full sm:block ${color}`} />}
      {timed && (
        <span className="hidden shrink-0 text-muted lg:inline">{formatTime(timed).replace(':00', '').toLowerCase()}</span>
      )}
      <span className="truncate">{event?.title ?? 'New event'}</span>
    </>
  )
  if (!event || !onOpen) {
    return (
      <div aria-hidden className={`${look} pointer-events-none bg-white shadow-lg`}>
        {content}
      </div>
    )
  }
  return (
    <Button variant="plain" data-event={event.id} aria-label={eventLabel(event)} className={look} onClick={() => onOpen(event)}>
      {content}
    </Button>
  )
}

/** A day's number, circled if it's today. Pressing it shows just that day. */
export function DayNumber({
  day,
  today,
  quiet = false,
  withWeekday = false,
  onDay,
}: {
  day: string
  today: string
  /** For days outside the month being shown. */
  quiet?: boolean
  withWeekday?: boolean
  onDay: (day: string) => void
}) {
  const size = withWeekday ? 'size-8 text-lg md:size-9 md:text-xl' : 'size-6 text-xs'
  return (
    <Button
      variant="plain"
      aria-label={formatDate(day, { weekday: 'long', month: 'long' })}
      aria-current={day === today ? 'date' : undefined}
      className="group flex flex-col items-center text-xs"
      onClick={() => onDay(day)}
    >
      {withWeekday && (
        <span className={day === today ? 'font-semibold text-primary' : 'text-muted'}>
          {formatDate(day, { month: undefined, day: undefined })}
        </span>
      )}
      <span
        className={`grid place-items-center rounded-full transition-colors ${size} ${
          day === today ? 'bg-primary font-semibold text-white' : `group-hover:bg-subtle ${quiet ? 'text-muted' : ''}`
        }`}
      >
        {Number(day.slice(8))}
      </span>
    </Button>
  )
}
