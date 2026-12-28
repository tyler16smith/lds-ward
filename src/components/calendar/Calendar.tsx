import { ChevronDown, ChevronLeft, ChevronRight, Columns3 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { wardToday } from '../../../shared/time.ts'
import { shiftView, shortTitle, viewTitle, VIEWS } from '../../lib/calendarGrid'
import type { ApiResult } from '../../lib/useApi'
import type { useCalendarView } from '../../lib/useCalendarView'
import { useSwipe } from '../../lib/useSwipe'
import { Button, FullPage, LoadError, Notice } from '../ui'
import { DropdownMenu } from '../ui/dropdowns'
import { phoneIconClass } from '../ui/styles'
import MonthGrid from './MonthGrid'
import MonthPicker from './MonthPicker'
import type { GridProps } from './parts'
import TimeGrid from './TimeGrid'

/**
 * The whole calendar page, for members and leaders. Without `onDraw` and `onMove`, it's only for looking.
 * On phones it's one row of buttons above the days. The title opens a month, and swiping changes the days.
 */
export default function Calendar({
  calendar,
  request,
  filter,
  action,
  error,
  children,
  ...grid
}: Pick<GridProps, 'events' | 'draft' | 'onDraw' | 'onMove' | 'onOpen'> & {
  calendar: ReturnType<typeof useCalendarView>
  request: ApiResult<unknown>
  /** Beside the view on a wide screen or a phone, and on its own line on a tablet. On phones, make it an icon. */
  filter?: ReactNode
  /** The main button, at the top right. */
  action: ReactNode
  error?: string
  /** Panels that open over the calendar. */
  children?: ReactNode
}) {
  const { view, date, days, setDate, show } = calendar
  const { label } = VIEWS.find((v) => v.value === view)!
  const loading = request.data === undefined
  const today = wardToday()
  const [picking, setPicking] = useState(false)
  const move = (by: 1 | -1) => setDate(shiftView(view, date, by))
  const swipe = useSwipe(move)
  const goToday = () => {
    setDate(today)
    setPicking(false)
  }
  const shared = { ...grid, days, loading, onDay: (day: string) => show('day', day) }

  return (
    <FullPage title="Calendar" hideWardBar className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 max-md:flex-nowrap max-md:gap-x-0 max-md:bg-white max-md:px-1 max-md:py-1 md:border-b md:border-edge">
        <h1 className="mr-3 text-2xl max-md:sr-only">Calendar</h1>
        <div className="mr-auto min-w-0 md:hidden">
          <Button
            variant="ghost"
            className="max-w-full text-xl"
            aria-expanded={picking}
            aria-label={`${viewTitle(view, date)}. Choose a day`}
            onClick={() => setPicking(!picking)}
          >
            <span className="truncate">{shortTitle(view, date, today)}</span>
            <ChevronDown aria-hidden className={`size-4 shrink-0 transition-transform ${picking ? 'rotate-180' : ''}`} />
          </Button>
        </div>
        <Button variant="ghost" className={`md:hidden ${phoneIconClass}`} aria-label="Today" onClick={goToday}>
          <span aria-hidden className="grid size-5.5 place-items-center rounded-md border-2 border-current text-xs leading-none font-bold">
            {Number(today.slice(8))}
          </span>
        </Button>
        <div className="flex min-w-0 flex-1 items-center gap-1 max-md:hidden">
          <Button variant="secondary" className="mr-1" onClick={goToday}>
            Today
          </Button>
          <Button variant="ghost" className="px-2" aria-label="Previous" onClick={() => move(-1)}>
            <ChevronLeft aria-hidden className="size-5" />
          </Button>
          <Button variant="ghost" className="px-2" aria-label="Next" onClick={() => move(1)}>
            <ChevronRight aria-hidden className="size-5" />
          </Button>
          <p aria-live="polite" className="ml-1 truncate text-lg font-semibold">
            {viewTitle(view, date)}
          </p>
        </div>
        {filter && <div className="md:order-last md:w-full xl:order-none xl:w-52">{filter}</div>}
        <DropdownMenu
          label={`View: ${label}`}
          className={phoneIconClass}
          trigger={
            <>
              <Columns3 aria-hidden className="size-5 md:hidden" />
              <span className="max-md:hidden">{label}</span>
              <ChevronDown aria-hidden className="size-4 max-md:hidden" />
            </>
          }
          groups={[VIEWS.map((v) => ({ label: v.label, onSelect: () => show(v.value) }))]}
        />
        {action}
      </div>
      {picking && (
        <div className="md:hidden">
          <MonthPicker
            date={date}
            onPick={(day) => {
              setDate(day)
              setPicking(false)
            }}
          />
        </div>
      )}
      {error && (
        <Notice tone="error" className="m-3">
          {error}
        </Notice>
      )}
      <div {...swipe} className="min-h-0 flex-1 touch-pan-y touch-pinch-zoom bg-white">
        {request.error ? (
          <div className="p-4">
            <LoadError request={request} />
          </div>
        ) : view === 'month' ? (
          <MonthGrid month={date.slice(0, 7)} {...shared} />
        ) : (
          <TimeGrid {...shared} />
        )}
        {loading && !request.error && (
          <span role="status" className="sr-only">
            Loading
          </span>
        )}
      </div>
      {children}
    </FullPage>
  )
}
