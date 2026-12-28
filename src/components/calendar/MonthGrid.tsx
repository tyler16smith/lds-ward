import { useEffect, useRef, useState } from 'react'
import { wardToday } from '../../../shared/time.ts'
import { slotTimes } from '../../lib/calendarGrid'
import { formatDate } from '../../lib/dates'
import { useCalendarDrag } from '../../lib/useCalendarDrag'
import { Button, SkeletonBox } from '../ui'
import { DayNumber, EventChip, type GridProps } from './parts'

/** The height of one event, and of the day's number above them, in pixels. */
const LINE = 22
const NUMBER = 30

/** A whole month, a row for each week. */
export default function MonthGrid({
  month,
  days,
  events,
  loading,
  draft,
  onDraw,
  onMove,
  onOpen,
  onDay,
}: GridProps & { month: string }) {
  const today = wardToday()
  const cells = useRef<HTMLDivElement>(null)
  const weeks = days.length / 7
  const [height, setHeight] = useState(0)

  useEffect(() => {
    if (!cells.current) return
    const watcher = new ResizeObserver(([entry]) => setHeight(entry.contentRect.height))
    watcher.observe(cells.current)
    return () => watcher.disconnect()
  }, [])
  /** How many lines fit in a day. */
  const lines = Math.max(1, Math.floor((height / weeks - NUMBER) / LINE))

  function spotAt(x: number, y: number) {
    const area = cells.current?.getBoundingClientRect()
    if (!area || y < area.top) return null
    const column = Math.max(0, Math.min(6, Math.floor(((x - area.left) / area.width) * 7)))
    const row = Math.min(weeks - 1, Math.floor(((y - area.top) / area.height) * weeks))
    return { date: days[row * 7 + column] }
  }
  const { drag, handlers } = useCalendarDrag({ events, spotAt, onDraw, onMove })
  const ghost = drag ?? (draft && { slot: draft, event: undefined })

  return (
    <div {...handlers} className={`flex h-full flex-col overflow-y-auto ${onDraw ? 'select-none [-webkit-touch-callout:none]' : ''}`}>
      <div aria-hidden className="grid shrink-0 grid-cols-7 border-b border-edge py-1.5 text-center text-xs text-muted">
        {days.slice(0, 7).map((day) => (
          <span key={day}>{formatDate(day, { month: undefined, day: undefined })}</span>
        ))}
      </div>
      <div
        ref={cells}
        className={`grid min-h-96 flex-1 grid-cols-7 ${onDraw ? 'cursor-pointer' : ''}`}
        style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {days.map((day, i) => {
          const all = events
            .filter((event) => event.date === day)
            .sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''))
          const shown = all.length > lines ? all.slice(0, lines - 1) : all
          return (
            <div
              key={day}
              role="group"
              aria-label={formatDate(day, { weekday: 'long', month: 'long' })}
              className={`min-w-0 overflow-hidden border-edge px-0.5 ${i % 7 ? 'border-l' : ''} ${i >= 7 ? 'border-t' : ''} ${day.startsWith(month) ? '' : 'bg-subtle/50'}`}
            >
              <div className="flex justify-center py-0.5">
                <DayNumber day={day} today={today} quiet={!day.startsWith(month)} onDay={onDay} />
              </div>
              <div className="grid gap-0.5">
                {ghost?.slot.date === day && (
                  <EventChip event={ghost.event && { ...ghost.event, ...slotTimes(ghost.slot) }} />
                )}
                {loading && i % 3 === 0 && <SkeletonBox className="h-5 rounded" />}
                {shown.map((event) => (
                  <EventChip key={event.id} event={event} faded={drag?.event?.id === event.id} onOpen={onOpen} />
                ))}
                {shown.length < all.length && (
                  <Button
                    variant="plain"
                    aria-label={`${all.length - shown.length} more on ${formatDate(day)}`}
                    className="h-5 truncate rounded px-1 text-left text-xs font-semibold text-muted hover:bg-subtle"
                    onClick={() => onDay(day)}
                  >
                    +{all.length - shown.length}
                    <span className="hidden sm:inline"> more</span>
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
