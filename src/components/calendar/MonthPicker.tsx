import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { wardToday } from '../../../shared/time.ts'
import { shiftView, viewDays, viewTitle } from '../../lib/calendarGrid'
import { formatDate } from '../../lib/dates'
import { useSwipe } from '../../lib/useSwipe'
import { Button } from '../ui'

/** A small month for jumping to a day. On phones it opens under the calendar's title. */
export default function MonthPicker({ date, onPick }: { date: string; onPick: (day: string) => void }) {
  const [month, setMonth] = useState(date)
  const today = wardToday()
  const move = (by: 1 | -1) => setMonth(shiftView('month', month, by))
  const swipe = useSwipe(move)
  const days = viewDays('month', month)

  return (
    <div {...swipe} className="touch-pan-y touch-pinch-zoom border-b border-edge bg-white px-2 pb-2 motion-safe:animate-fade-in">
      <div className="flex items-center justify-between">
        <Button variant="ghost" aria-label="Previous month" onClick={() => move(-1)}>
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
        <p aria-live="polite" className="font-semibold">
          {viewTitle('month', month)}
        </p>
        <Button variant="ghost" aria-label="Next month" onClick={() => move(1)}>
          <ChevronRight aria-hidden className="size-5" />
        </Button>
      </div>
      <div aria-hidden className="grid grid-cols-7 py-1 text-center text-xs text-muted">
        {days.slice(0, 7).map((day) => (
          <span key={day}>{formatDate(day, { month: undefined, day: undefined })}</span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => (
          <Button
            key={day}
            variant="plain"
            aria-label={formatDate(day, { weekday: 'long', month: 'long' })}
            aria-current={day === today ? 'date' : undefined}
            aria-pressed={day === date}
            className="grid h-10 place-items-center"
            onClick={() => onPick(day)}
          >
            <span
              className={`grid size-9 place-items-center rounded-full ${
                day === today
                  ? 'bg-primary font-semibold text-white'
                  : day === date
                    ? 'bg-edge font-semibold'
                    : day.startsWith(month.slice(0, 7))
                      ? ''
                      : 'text-muted'
              }`}
            >
              {Number(day.slice(8))}
            </span>
          </Button>
        ))}
      </div>
    </div>
  )
}
