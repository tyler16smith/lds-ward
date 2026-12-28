import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { wardDate, wardToday } from '../../shared/time.ts'
import type { Response } from '../lib/api'
import { formatClock, formatDate, formatInstant, monthGrid, shiftMonth } from '../lib/dates'
import { nextStep, timesWith, type Choose, type TimeChoice } from '../lib/timeChoice'
import { useSwipe } from '../lib/useSwipe'
import { StepDone, StepTitle } from './BookingSteps'
import { Button, EmptyState, Notice, Skeleton } from './ui'

type Open = Pick<Response<'GET /api/appointments/slots'>, 'leaders' | 'times'>

const dayOf = (startsAt: string) => wardDate(new Date(startsAt))
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function Who({ open: { leaders, times }, onPick }: { open: Open; onPick: (leaderId: number | null) => void }) {
  const choices = [
    { id: null, name: 'First available', calling: 'Whoever is free at the time you pick' },
    ...leaders,
  ]
  return (
    <section>
      <StepTitle>Who with?</StepTitle>
      <div className="mt-3 grid gap-2">
        {choices.map(({ id, name, calling }) => {
          const first = timesWith(times, id)[0]
          return (
            <Button
              key={id}
              variant="option"
              disabled={!first}
              className="flex flex-wrap items-center justify-between gap-x-4 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted"
              onClick={() => onPick(id)}
            >
              <span>
                <span className="block font-semibold">{name}</span>
                <span className="block text-sm text-muted">{calling}</span>
              </span>
              <span className="text-sm text-muted">{first ? `Next open ${formatDate(dayOf(first.startsAt))}` : 'No open times'}</span>
            </Button>
          )
        })}
      </div>
    </section>
  )
}

/** A whole month with the open days filled in. The rest are gray, even days that are over, and can't be pressed. */
function OpenDays({ days, day, onPick }: { days: Set<string>; day?: string; onPick: (day: string) => void }) {
  const sorted = [...days].sort()
  const [first, last] = [sorted[0].slice(0, 7), sorted[sorted.length - 1].slice(0, 7)]
  const [seen, setMonth] = useState(day?.slice(0, 7) ?? first)
  // Another leader's open days can be in other months.
  const month = seen < first ? first : seen > last ? last : seen
  const today = wardToday()
  const move = (by: 1 | -1) => {
    const next = shiftMonth(month, by)
    if (next >= first && next <= last) setMonth(next)
  }
  const swipe = useSwipe(move)
  const cells = monthGrid(month)

  return (
    <div {...swipe} className="touch-pan-y touch-pinch-zoom">
      <div className="flex items-center justify-between">
        <p aria-live="polite" className="text-lg font-semibold">
          {formatDate(`${month}-01`, { weekday: undefined, day: undefined, month: 'long', year: 'numeric' })}
        </p>
        <div className="-mr-2 flex">
          <Button variant="ghost" aria-label="Previous month" disabled={month <= first} onClick={() => move(-1)}>
            <ChevronLeft aria-hidden className="size-5" />
          </Button>
          <Button variant="ghost" aria-label="Next month" disabled={month >= last} onClick={() => move(1)}>
            <ChevronRight aria-hidden className="size-5" />
          </Button>
        </div>
      </div>
      <Weekdays />
      <div className="grid grid-cols-7 gap-y-1">
        {cells.map((date, i) => {
          if (!date) return <span key={i} />
          const open = days.has(date)
          return (
            <Button
              key={date}
              variant="plain"
              disabled={!open}
              aria-label={`${formatDate(date, { weekday: 'long', month: 'long' })}${open ? '' : ', no open times'}`}
              aria-current={date === today ? 'date' : undefined}
              aria-pressed={open ? date === day : undefined}
              className="group grid place-items-center"
              onClick={() => onPick(date)}
            >
              <span
                className={`relative grid size-11 place-items-center rounded-full transition-colors ${
                  date === day
                    ? 'bg-primary font-semibold text-white'
                    : open
                      ? 'bg-primary/10 font-semibold text-primary group-hover:bg-primary/20'
                      : 'text-muted'
                }`}
              >
                {Number(date.slice(8))}
                {date === today && <span aria-hidden className="absolute bottom-1.5 size-1 rounded-full bg-current" />}
              </span>
            </Button>
          )
        })}
      </div>
    </div>
  )
}

function Weekdays() {
  return (
    <div aria-hidden className="grid grid-cols-7 py-2 text-center text-xs text-muted">
      {WEEKDAYS.map((name) => (
        <span key={name}>{name}</span>
      ))}
    </div>
  )
}

/** A month, then that day's times. Where there's room they sit side by side. On a phone the times take the month's place. */
function When({
  times,
  choice,
  onChoose,
  stay,
  problem,
}: {
  times: Open['times']
  choice: TimeChoice
  onChoose: Choose
  stay: boolean
  problem?: string
}) {
  const [pressed, setPressed] = useState<string>()
  const days = new Set(times.map((t) => dayOf(t.startsAt)))
  const day = choice.day && days.has(choice.day) ? choice.day : undefined
  const clocks = [...new Set(times.filter((t) => dayOf(t.startsAt) === day).map((t) => t.startsAt))]

  return (
    <section className="@container">
      <StepTitle>Choose a day and time</StepTitle>
      <p className="mt-1 text-sm text-muted">All times are Mountain Time.</p>
      {problem && (
        <Notice tone="error" className="mt-3">
          {problem}
        </Notice>
      )}
      {days.size === 0 ? (
        <EmptyState>They have no open times right now. Try First available.</EmptyState>
      ) : (
        <div className="mt-4 grid gap-8 @xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
          <div className={day ? '@max-xl:hidden' : ''}>
            <OpenDays
              days={days}
              day={day}
              onPick={(date) => {
                setPressed(undefined)
                onChoose({ leaderId: choice.leaderId, day: date }, { replace: day !== undefined })
              }}
            />
          </div>
          {day && (
            <div key={day} className="motion-safe:animate-fade-in">
              <Button
                variant="ghost"
                className="mb-1 -ml-3 @xl:hidden"
                onClick={() => onChoose({ leaderId: choice.leaderId }, { replace: true })}
              >
                <ArrowLeft aria-hidden className="size-4 shrink-0" />
                All days
              </Button>
              <h3 data-step tabIndex={-1} className="scroll-mt-20 text-lg outline-none @xl:pt-2">
                {formatDate(day, { weekday: 'long', month: 'long' })}
              </h3>
              <div className="mt-3 grid gap-2">
                {clocks.map((startsAt) => {
                  const on = startsAt === (stay ? choice.startsAt : pressed)
                  const next = on && !stay
                  return (
                    <div key={startsAt} className="flex">
                      <Button
                        variant={on ? 'primary' : 'secondary'}
                        className="min-w-0 flex-1"
                        aria-pressed={on}
                        onClick={() => (stay ? onChoose({ ...choice, startsAt }) : setPressed(startsAt))}
                      >
                        {formatClock(startsAt)}
                      </Button>
                      {/* Always there, with no width until its time is pressed, so it can grow in from the right and shrink away.
                          Lined up on the right, so it never sticks out past the screen while it's narrow. */}
                      {!stay && (
                        <div
                          inert={!next}
                          className={`flex min-w-0 basis-0 justify-end duration-300 ease-out motion-safe:transition-[flex-grow,margin,opacity] ${
                            next ? 'ml-2 grow' : 'ml-0 grow-0 overflow-hidden opacity-0'
                          }`}
                        >
                          <Button
                            variant="secondary"
                            className="w-full border-primary"
                            aria-label={`Next, with ${formatClock(startsAt)}`}
                            onClick={() => onChoose({ ...choice, startsAt })}
                          >
                            Next
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** Picks who to meet with, then a day in a month, then a time, one step at a time. Steps that are done shrink to a line. */
export default function TimePicker({
  open,
  choice,
  onChoose,
  stay = false,
  problem,
}: {
  open: Open
  choice: TimeChoice
  onChoose: Choose
  /** Keeps the times on screen once one is picked, for a form that saves right below. */
  stay?: boolean
  /** Why they're choosing a time again, like someone else taking it. */
  problem?: string
}) {
  const { leaders, times } = open
  if (times.length === 0) {
    return <EmptyState>No open times for this right now. Check back later or contact a ward leader.</EmptyState>
  }
  const step = nextStep(open, choice)
  if (step === 'who') return <Who open={open} onPick={(leaderId) => onChoose({ leaderId })} />

  const leader = leaders.length === 1 ? leaders[0] : leaders.find((l) => l.id === choice.leaderId)
  return (
    <>
      <StepDone label="Who with" onChange={leaders.length > 1 ? () => onChoose({}) : undefined}>
        {leader ? `${leader.name}, ${leader.calling}` : 'First available'}
      </StepDone>
      {step === 'done' && !stay ? (
        <StepDone label="Day and time" onChange={() => onChoose({ leaderId: choice.leaderId, day: choice.day })}>
          {formatInstant(choice.startsAt!)}
        </StepDone>
      ) : (
        <div className="mt-6">
          <When times={timesWith(times, choice.leaderId)} choice={choice} onChoose={onChoose} stay={stay} problem={problem} />
        </div>
      )}
    </>
  )
}

/** The first question, about who. Its title stays the same, so only the choices load. */
export function TimePickerSkeleton() {
  return (
    <section>
      <h2 className="text-2xl">Who with?</h2>
      <div className="mt-3 grid gap-2">
        {['w-32', 'w-40', 'w-36', 'w-44'].map((width, i) => (
          <Button key={i} variant="option" disabled className="flex flex-wrap items-center justify-between gap-x-4">
            <span>
              <span className="block font-semibold">
                <Skeleton className={width} />
              </span>
              <span className="block text-sm text-muted">
                <Skeleton className="w-24" />
              </span>
            </span>
            <span className="text-sm text-muted">
              <Skeleton className="w-28" />
            </span>
          </Button>
        ))}
      </div>
    </section>
  )
}
