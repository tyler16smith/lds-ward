import { BatteryFull, ChevronLeft, Lock, MessageSquare, SignalHigh, Wifi } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { sayTime, wardToday } from '../../../shared/time.ts'
import ChangeAppointmentPage from '../../pages/ChangeAppointmentPage'
import InvitePage from '../../pages/InvitePage'
import { formatDate } from '../../lib/dates'
import { DEMO_WARD, type DemoText } from '../../lib/demoWard'
import { useFit } from '../../lib/useFit'
import { Button, Notice, Page } from '../ui'
import { DialogHostContext } from '../ui/dialogHost'

/** An iPhone's size, with its frame. Keep the classes at the bottom of this file the same. */
const SIZE = { width: 402, height: 830 }

/** A phone's clock leaves out AM and PM. */
const clock = (at: Date) => sayTime(at).replace(/ [AP]M$/, '')

function StatusBar({ now }: { now: Date }) {
  return (
    <div aria-hidden className="flex shrink-0 items-center justify-between px-6 pt-3 pb-1.5 text-sm font-semibold">
      <span>{clock(now)}</span>
      <span className="flex items-center gap-1">
        <SignalHigh className="size-4" />
        <Wifi className="size-4" />
        <BatteryFull className="size-5" />
      </span>
    </div>
  )
}

function Notification({ text, onOpen }: { text: DemoText; onOpen: () => void }) {
  return (
    <Button
      variant="plain"
      className="flex w-full items-start gap-3 rounded-2xl bg-white p-3 text-left text-ink shadow-lg shadow-ink/20 motion-safe:animate-drop-in"
      onClick={onOpen}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-pine text-white">
        <MessageSquare aria-hidden className="size-5" />
      </span>
      <span className="min-w-0 text-sm">
        <span className="flex justify-between gap-3">
          <span className="font-semibold">{DEMO_WARD.name}</span>
          <span className="text-muted">now</span>
        </span>
        <span className="line-clamp-3 wrap-anywhere">{text.body}</span>
      </span>
    </Button>
  )
}

/** A text, with its links as buttons that open on this phone. */
function Bubble({ text, onLink }: { text: DemoText; onLink: (url: string) => void }) {
  return (
    <p
      className={`w-fit max-w-[85%] rounded-2xl px-3.5 py-2 text-base leading-snug wrap-anywhere whitespace-pre-line ${
        text.fromWard ? 'rounded-bl-sm bg-subtle' : 'ml-auto rounded-br-sm bg-send text-white'
      }`}
    >
      {text.body.split(/(https?:\/\/\S+)/).map((part, i) =>
        i % 2 === 0 ? (
          part
        ) : (
          <Button key={i} variant="plain" className="text-left font-semibold wrap-anywhere text-primary" onClick={() => onLink(part)}>
            {part.replace(/^https?:\/\//, '')}
          </Button>
        ),
      )}
    </p>
  )
}

function Messages({ texts, onLink }: { texts: DemoText[]; onLink: (url: string) => void }) {
  const end = useRef<HTMLDivElement>(null)
  // Only this list scrolls, never the page around the phone.
  useEffect(() => {
    const list = end.current
    if (list) list.scrollTop = list.scrollHeight
  }, [texts.length])
  return (
    <>
      <div className="grid justify-items-center gap-1 border-b border-edge pb-3">
        <span className="grid size-11 place-items-center rounded-full bg-pine font-semibold text-white">{DEMO_WARD.name[0]}</span>
        <p className="text-sm font-semibold">{DEMO_WARD.name}</p>
      </div>
      <div ref={end} role="log" aria-label="Texts" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4 font-system">
        {texts.map((text) => (
          <Bubble key={text.id} text={text} onLink={onLink} />
        ))}
      </div>
    </>
  )
}

function Elsewhere({ onBack }: { onBack: () => void }) {
  return (
    <Page title="Not in the demo">
      <Notice>
        <p>On a real ward’s site, this opens the ordinary booking page.</p>
        <Button className="mt-3" onClick={onBack}>
          Back to texts
        </Button>
      </Notice>
    </Page>
  )
}

/** The real pages a member sees, with a router of their own. */
function Browser({ url, booked, onBack }: { url: string; booked: boolean; onBack: () => void }) {
  const { host: site, pathname, search, hash } = new URL(url)
  const [screen, setScreen] = useState<HTMLElement | null>(null)
  const [layer, setLayer] = useState<HTMLElement | null>(null)
  const host = useMemo(() => (screen && layer ? { page: screen, layer } : null), [screen, layer])
  // The page asks the window to go to the top after booking, but here the window is the phone.
  useEffect(() => {
    screen?.scrollTo(0, 0)
  }, [screen, booked])
  return (
    <>
      <div className="flex items-center gap-1 border-b border-edge px-2 pb-2">
        <Button variant="ghost" className="px-1.5" onClick={onBack}>
          <ChevronLeft aria-hidden className="size-4 shrink-0" />
          Texts
        </Button>
        <p className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-subtle px-3 py-1.5 text-sm">
          <Lock aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{site}</span>
        </p>
      </div>
      <div className="relative isolate min-h-0 flex-1 overflow-clip">
        <div ref={setScreen} className="h-full overflow-y-auto overscroll-contain [&_main:not([data-compact])_h1]:text-3xl [&_main]:px-4">
          <DialogHostContext value={host}>
            <MemoryRouter basename={`/${DEMO_WARD.slug}`} initialEntries={[pathname + search + hash]}>
              <Routes>
                <Route path="/b/:token" element={<InvitePage />} />
                <Route path="/appt/change" element={<ChangeAppointmentPage />} />
                <Route path="*" element={<Elsewhere onBack={onBack} />} />
              </Routes>
            </MemoryRouter>
          </DialogHostContext>
        </div>
        {/* Side panels and questions open here, over the page and not the whole window. */}
        <div ref={setLayer} className="pointer-events-none absolute inset-0" />
      </div>
    </>
  )
}

/**
 * A member's phone: a lock screen, their texts, and the pages the links open. It starts locked, so give it a new key
 * to lock it again. Beside the leader it's drawn at an iPhone's size and shrunk to fit. On a small screen it fills the
 * room instead, because shrinking would make it too small to read and tap.
 */
export default function Phone({
  name,
  texts,
  booked,
  now,
  pageFor,
}: {
  name: string
  texts: DemoText[]
  booked: boolean
  now: Date
  /** Where a text's short link leads. */
  pageFor: (url: string) => string
}) {
  const [view, setView] = useState<'locked' | 'texts' | { url: string }>('locked')
  const [room, scale] = useFit(SIZE.width, SIZE.height)
  const [seen, setSeen] = useState(texts.length)
  const unread = texts.slice(seen)
  const inBrowser = typeof view === 'object'

  // Over a page, a notification leaves after a while, so it doesn't hide what's under it.
  useEffect(() => {
    if (!inBrowser || texts.length === seen) return
    const timer = setTimeout(() => setSeen(texts.length), 6000)
    return () => clearTimeout(timer)
  }, [inBrowser, texts.length, seen])

  const openTexts = () => {
    setSeen(texts.length)
    setView('texts')
  }
  const follow = (url: string) => {
    setSeen(texts.length)
    setView({ url: pageFor(url) })
  }

  let screen: ReactNode
  if (view === 'locked') {
    screen = (
      <div className="flex h-full flex-col bg-linear-to-b from-navy to-pine text-white">
        <StatusBar now={now} />
        <div className="mt-8 text-center">
          <p>{formatDate(wardToday(now), { weekday: 'long', month: 'long' })}</p>
          <p className="font-system text-7xl font-semibold">{clock(now)}</p>
        </div>
        <div className="mt-auto grid gap-2 p-3 pb-8">
          {unread.length === 0 && <p className="pb-6 text-center text-sm text-white/80">No new texts</p>}
          {unread.slice(-3).map((text) => (
            <Notification key={text.id} text={text} onOpen={openTexts} />
          ))}
        </div>
      </div>
    )
  } else {
    screen = (
      <div className="flex h-full flex-col bg-canvas">
        <StatusBar now={now} />
        {typeof view === 'object' ? (
          <Browser key={view.url} url={view.url} booked={booked} onBack={openTexts} />
        ) : (
          <Messages texts={texts} onLink={follow} />
        )}
        {inBrowser && unread.length > 0 && (
          <div className="absolute inset-x-2 top-10">
            <Notification key={unread.at(-1)!.id} text={unread.at(-1)!} onOpen={openTexts} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div ref={room} className="flex size-full items-center justify-center">
      <section
        aria-label={`${name}’s phone`}
        className="size-full max-w-[24rem] shrink-0 rounded-[3.4rem] bg-ink p-2.5 shadow-2xl shadow-ink/25 max-lg:transform-none! max-lg:rounded-[3rem] lg:h-[830px] lg:w-[402px] lg:max-w-none"
        style={{ transform: `scale(${scale})` }}
      >
        <div className="relative h-full overflow-clip rounded-[2.8rem] max-lg:rounded-[2.4rem]">{screen}</div>
      </section>
    </div>
  )
}
