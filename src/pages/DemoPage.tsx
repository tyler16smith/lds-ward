import { RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import Phone from '../components/demo/Phone'
import { Badge, Button, ButtonLink } from '../components/ui'
import { createDemoWard, DEMO_LEADER, DEMO_TYPE, type DemoState } from '../lib/demoWard'
import { startPretending } from '../lib/pretend'
import { SITE_NAME } from '../lib/site'
import type { Role } from '../../shared/permissions.ts'
import Outreach from './portal/Outreach'

// Before anything here is drawn, so not one request can go to the real server.
const ward = createDemoWard({ origin: window.location.origin })
startPretending(ward)

/** The ward's clock, for the phone. */
function useNow() {
  const [now, setNow] = useState(ward.now)
  useEffect(() => {
    const update = () => setNow(ward.now())
    const timer = setInterval(update, 1000)
    const stop = ward.subscribe(update)
    return () => {
      clearInterval(timer)
      stop()
    }
  }, [])
  return now
}

const ROLE: Role = 'bishopric'

type Side = 'leader' | 'phone'

/** What to do next, and a button that helps. */
function hintFor(
  { step, owner, reminder }: DemoState,
  toSend: () => void,
  show: (side: Side) => void,
): { text: string; action?: ReactNode } {
  const name = owner.firstName
  const skip = reminder && (
    <Button
      variant="secondary"
      onClick={() => {
        ward.skipToReminder()
        show('phone')
      }}
    >
      {reminder === 'day' ? 'Skip to the day before' : 'Skip to an hour before'}
    </Button>
  )
  const seeList = (
    <Button variant="secondary" className="lg:hidden" onClick={() => show('leader')}>
      See the list
    </Button>
  )
  switch (step) {
    case 'send':
      return {
        text: 'You lead a made-up ward. Look over the message, then send it.',
        action: (
          <Button variant="secondary" onClick={toSend}>
            Go to Send
          </Button>
        ),
      }
    case 'open':
      return { text: `${name} got your text. Open it on the phone, then tap the link.` }
    case 'book':
      return { text: `Now you’re ${name}. Pick a time, and check the box to get reminders.` }
    case 'booked':
      return skip
        ? { text: `${name} is booked, and your list shows it. A reminder goes out by itself.`, action: skip }
        : { text: `${name} is booked, and your list shows it. Next, text only the people who haven’t booked.`, action: seeList }
    case 'reminded':
      return { text: 'You didn’t have to send that reminder. Next, text only the people who haven’t booked.', action: seeList }
    case 'done':
      return {
        text: 'That’s it. Booking works today, and texting turns on once your ward’s number is registered.',
        action: (
          <ButtonLink variant="secondary" href="/start">
            Set up your ward
          </ButtonLink>
        ),
      }
  }
}

function Hint({ state, toSend, show }: { state: DemoState; toSend: () => void; show: (side: Side) => void }) {
  const { text, action } = hintFor(state, toSend, show)
  return (
    <div className="flex min-h-15 flex-wrap items-center justify-center gap-x-5 gap-y-2 bg-navy px-4 py-2 text-white">
      <p role="status">{text}</p>
      {action}
    </div>
  )
}

/** The real outreach page beside a member's phone, in a made-up ward that lives only in this tab. */
export default function DemoPage() {
  const state = useSyncExternalStore(ward.subscribe, ward.state)
  const now = useNow()
  const [side, setSide] = useState<Side>('leader')
  const leader = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.title = `Demo · ${SITE_NAME}`
  }, [])

  // Sending is at the bottom of the page, and the results that replace it start at the top.
  useEffect(() => {
    leader.current?.scrollTo(0, 0)
  }, [state.lists])

  // On a small screen only one side shows, so go to the phone when a list's text arrives there.
  const { step, owner, texts } = state
  const arrived = step !== 'send' && texts.length > 0
  const shownFor = useRef('')
  useEffect(() => {
    const turn = `${owner.id} ${step === 'done'}`
    if (!arrived || shownFor.current === turn) return
    shownFor.current = turn
    const timer = setTimeout(() => setSide('phone'), 1200)
    return () => clearTimeout(timer)
  }, [arrived, owner.id, step])

  const toSend = () => {
    setSide('leader')
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches
    // After it shows, because a hidden pane can't scroll.
    requestAnimationFrame(() => leader.current?.scrollTo({ top: leader.current.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }))
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-edge bg-white px-4 py-2 lg:px-8">
        <div className="flex items-center gap-3">
          <ButtonLink variant="plain" href="/" className="font-display text-xl tracking-tight">
            {SITE_NAME}
          </ButtonLink>
          <Badge>Demo: nothing is really sent</Badge>
        </div>
        <div className="-mr-3 flex max-lg:hidden">
          <Button variant="ghost" onClick={() => window.location.reload()}>
            <RotateCcw aria-hidden className="size-4 shrink-0" />
            Start over
          </Button>
          <ButtonLink variant="ghost" href="/start">
            Set up your ward
          </ButtonLink>
        </div>
      </header>

      <Hint state={state} toSend={toSend} show={setSide} />

      <div role="group" aria-label="Show" className="flex items-center gap-2 border-b border-edge bg-white px-4 py-2 lg:hidden">
        <Button variant="chip" aria-pressed={side === 'leader'} onClick={() => setSide('leader')}>
          Leader
        </Button>
        <Button variant="chip" aria-pressed={side === 'phone'} onClick={() => setSide('phone')}>
          {owner.firstName}’s phone
        </Button>
        <Button variant="ghost" className="ml-auto" onClick={() => window.location.reload()}>
          Start over
        </Button>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_28rem]">
        <div ref={leader} className={`overflow-y-auto overscroll-contain ${side === 'phone' ? 'max-lg:hidden' : ''}`}>
          <MemoryRouter initialEntries={[`/portal/outreach?new=1&type=${DEMO_TYPE}`]}>
            <Outreach userName={DEMO_LEADER} role={ROLE} />
          </MemoryRouter>
        </div>
        <div
          className={`flex min-h-0 flex-col items-center justify-center gap-3 border-edge bg-subtle p-3 motion-safe:animate-fade-in lg:border-l lg:px-6 lg:py-4 ${
            side === 'leader' ? 'max-lg:hidden' : ''
          }`}
        >
          <p className="text-sm font-semibold text-muted max-lg:hidden">{owner.firstName}’s phone</p>
          <div className="min-h-0 w-full flex-1">
            <Phone key={`${owner.id} ${state.skips}`} name={owner.firstName} texts={texts} booked={step === 'booked'} now={now} />
          </div>
        </div>
      </div>
    </div>
  )
}
