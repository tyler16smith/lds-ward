import { Lock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { wardTime, wardToday } from '../../../shared/time.ts'
import { DAY_MINUTES, layOut, SHORTEST, shownEnd, slotOf, slotTimes, toMinutes, type Slot } from '../../lib/calendarGrid'
import { formatDate, formatSpan, formatTime, type WardEvent } from '../../lib/dates'
import { orgColor } from '../../lib/orgColor'
import { useCalendarDrag } from '../../lib/useCalendarDrag'
import { Button, SkeletonBox } from '../ui'
import { DayNumber, EventChip, eventLabel, type GridProps } from './parts'

const HOUR_PX = 48
const FIRST_HOUR_SEEN = 8
const percent = (minutes: number) => `${(minutes / DAY_MINUTES) * 100}%`
const boxStyle = (start: number, end: number) => ({
  top: percent(start),
  height: `calc(${percent(Math.max(end - start, SHORTEST))} - 2px)`,
})

/** The time, updated each minute. */
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

/** A new event being drawn, or an old one where it would land. */
function Ghost({ slot, event }: { slot: Slot; event?: WardEvent }) {
  if (slot.start === null) return null
  const { startTime, endTime } = slotTimes(slot)
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-x-0 z-10 overflow-hidden rounded-md px-1.5 py-0.5 text-xs leading-3.5 text-white shadow-lg ${orgColor(event?.organization ?? 'Bishopric')}`}
      style={boxStyle(slot.start, shownEnd(slot.start, slot.end))}
    >
      <p className="truncate font-semibold">{event?.title ?? 'New event'}</p>
      <p className="truncate">{formatSpan(startTime, endTime)}</p>
    </div>
  )
}

/** One to seven days side by side, with time running down, like Google Calendar. */
export default function TimeGrid({ days, events, loading, draft, onDraw, onMove, onOpen, onDay }: GridProps) {
  const now = useNow()
  const today = wardToday(now)
  const body = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLDivElement>(null)

  function spotAt(x: number, y: number) {
    const area = body.current?.getBoundingClientRect()
    const top = header.current?.getBoundingClientRect()
    if (!area || !top || x < area.left) return null
    const column = Math.min(days.length - 1, Math.floor(((x - area.left) / area.width) * days.length))
    const minute = y < top.bottom ? null : ((y - area.top) / area.height) * DAY_MINUTES
    return { date: days[column], minute: minute && Math.max(0, Math.min(DAY_MINUTES, minute)) }
  }
  const { drag, handlers } = useCalendarDrag({ events, spotAt, onDraw, onMove })
  const scroller = handlers.ref

  // Start at the morning. Nobody plans anything at 3 AM.
  useEffect(() => {
    scroller.current?.scrollTo({ top: FIRST_HOUR_SEEN * HOUR_PX - 8 })
  }, [scroller])

  const ghost = drag ?? (draft && { slot: draft })
  const columns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }

  /** The row for events with no time. Without any, a calendar that's only for looking leaves it out. */
  const untimed = onDraw !== undefined || events.some((event) => !event.startTime && days.includes(event.date))

  return (
    <div {...handlers} className={`h-full overflow-y-auto overscroll-contain ${onDraw ? 'select-none [-webkit-touch-callout:none]' : ''}`}>
      <div ref={header} className="sticky top-0 z-20 flex border-b border-edge bg-white">
        <div className="flex w-12 shrink-0 items-end justify-end pr-2 pb-1.5 text-xs text-muted md:w-16">{untimed && 'TBD'}</div>
        <div className="grid flex-1" style={columns}>
          {days.map((day) => (
            <div key={day} className="min-w-0 border-l border-edge pb-1">
              <div className="flex justify-center py-1">
                <DayNumber day={day} today={today} onDay={onDay} withWeekday />
              </div>
              <div className={`grid content-start gap-0.5 px-0.5 ${untimed ? 'min-h-6' : ''} ${onDraw ? 'cursor-pointer' : ''}`}>
                {events
                  .filter((event) => event.date === day && !event.startTime)
                  .map((event) => (
                    <EventChip key={event.id} event={event} faded={drag?.event?.id === event.id} onOpen={onOpen} />
                  ))}
                {ghost?.slot.date === day && ghost.slot.start === null && <EventChip event={ghost.event} />}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex" style={{ height: 24 * HOUR_PX }}>
        <div aria-hidden className="relative w-12 shrink-0 text-right text-xs text-muted md:w-16">
          {Array.from({ length: 23 }, (_, i) => (
            <span key={i} className="absolute right-2 -translate-y-1/2" style={{ top: (i + 1) * HOUR_PX }}>
              {formatTime(`${i + 1}:00`).replace(':00', '')}
            </span>
          ))}
        </div>
        <div ref={body} className={`grid flex-1 ${onDraw ? 'cursor-pointer' : ''}`} style={columns}>
          {days.map((day, i) => {
            const timed = events.flatMap((event) => {
              const { start, end } = slotOf(event)
              return event.date === day && start !== null ? [{ event, start, end: shownEnd(start, end) }] : []
            })
            return (
              <div
                key={day}
                role="group"
                aria-label={formatDate(day, { weekday: 'long', month: 'long' })}
                className={`relative min-w-0 border-l border-edge ${day === today ? 'bg-primary/3' : ''}`}
              >
                {Array.from({ length: 23 }, (_, hour) => (
                  <div
                    key={hour}
                    aria-hidden
                    className="absolute inset-x-0 border-t border-edge"
                    style={{ top: (hour + 1) * HOUR_PX }}
                  />
                ))}
                <div className="absolute inset-y-0 right-1 left-0.5 motion-safe:animate-fade-in md:right-2">
                  {loading && (
                    <div className="absolute inset-x-0" style={boxStyle((i % 2 ? 19 : 10) * 60, (i % 2 ? 20 : 12) * 60)}>
                      <SkeletonBox className="h-full rounded-md" />
                    </div>
                  )}
                  {layOut(timed).map(({ item: { event, start, end }, column, columns: across }) => (
                    <Button
                      key={event.id}
                      variant="plain"
                      data-event={event.id}
                      aria-label={eventLabel(event)}
                      className={`absolute flex flex-col items-stretch overflow-hidden rounded-md px-1.5 py-0.5 text-left text-xs leading-3.5 text-white transition-[filter] hover:z-10 hover:brightness-115 ${orgColor(event.organization)} ${drag?.event?.id === event.id ? 'opacity-40' : ''}`}
                      style={{
                        ...boxStyle(start, end),
                        left: `${(column / across) * 100}%`,
                        width: `calc(${100 / across}% - ${column < across - 1 ? 2 : 0}px)`,
                      }}
                      onClick={() => onOpen(event)}
                    >
                      <span className={`shrink-0 font-semibold ${end - start < 75 ? 'truncate' : 'line-clamp-2'}`}>{event.title}</span>
                      <span className="shrink-0 truncate">{formatSpan(event.startTime, event.endTime)}</span>
                      {event.location && (
                        <span className="flex shrink-0 items-center gap-1">
                          {event.locationPrivate && <Lock className="size-3 shrink-0" />}
                          <span className="truncate">{event.location}</span>
                        </span>
                      )}
                      {onMove && <span data-resize className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />}
                    </Button>
                  ))}
                  {ghost?.slot.date === day && <Ghost {...ghost} />}
                </div>
                {day === today && (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-danger before:absolute before:-top-1 before:-left-1.5 before:size-2.5 before:rounded-full before:bg-danger"
                    style={{ top: percent(toMinutes(wardTime(now))) }}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
