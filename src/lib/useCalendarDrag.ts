import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { clickSlot, drawSlot, moveSlot, resizeSlot, sameSlot, slotOf, type Slot, type Spot } from './calendarGrid'
import type { WardEvent } from './dates'

/** What is being drawn (no event) or dragged, and where it would land. */
export type Drag = { event?: WardEvent; slot: Slot }

type Press = {
  pointer: number
  touch: boolean
  x: number
  y: number
  from: Spot
  event?: WardEvent
  resize: boolean
  /** Set once it's a drag and not a click. */
  slot?: Slot
}

/** How long a finger holds before it drags. */
export const HOLD_MS = 400
/** How far a pointer wanders before it counts as moving. */
const SLOP = 5
/** Dragging this close to the top or bottom scrolls. */
const EDGE = 36

/**
 * Drawing new events and dragging old ones, with a mouse or a finger. A finger has to hold first, because
 * moving right away is scrolling. Spread `handlers` on the grid. Inside it, an event is a button with
 * `data-event` set to its id, and a handle inside that with `data-resize` changes when it ends.
 * Without `onDraw` or `onMove`, that part does nothing.
 */
export function useCalendarDrag({
  events,
  spotAt,
  onDraw,
  onMove,
}: {
  events: WardEvent[]
  /** What's under a point on the screen, or null if it isn't part of the calendar. */
  spotAt: (x: number, y: number) => Spot | null
  onDraw?: (slot: Slot) => void
  onMove?: (event: WardEvent, slot: Slot) => void
}) {
  const grid = useRef<HTMLDivElement>(null)
  const press = useRef<Press | null>(null)
  const hold = useRef<number | undefined>(undefined)
  const skipClick = useRef(false)
  const [drag, setDrag] = useState<Drag | null>(null)

  function stop() {
    clearTimeout(hold.current)
    press.current = null
    setDrag(null)
  }

  useEffect(() => {
    const el = grid.current
    // Only a listener that was there before the touch began can stop the page from scrolling.
    const holdStill = (e: TouchEvent) => {
      if (press.current?.slot) e.preventDefault()
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !press.current) return
      skipClick.current = true
      stop()
    }
    el?.addEventListener('touchmove', holdStill, { passive: false })
    window.addEventListener('keydown', cancel)
    return () => {
      clearTimeout(hold.current)
      el?.removeEventListener('touchmove', holdStill)
      window.removeEventListener('keydown', cancel)
    }
  }, [])

  function dragTo(p: Press, x: number, y: number) {
    const to = spotAt(x, y) ?? p.from
    if (!p.event) p.slot = drawSlot(p.from, to)
    else if (p.resize) p.slot = resizeSlot(slotOf(p.event), to)
    else p.slot = moveSlot(slotOf(p.event), p.from, to)
    setDrag({ event: p.event, slot: p.slot })
  }

  function lift(p: Press, x: number, y: number) {
    grid.current?.setPointerCapture(p.pointer)
    dragTo(p, x, y)
  }

  const handlers = {
    ref: grid,
    onPointerDown(e: PointerEvent<HTMLElement>) {
      skipClick.current = false
      if (e.button !== 0 || !e.isPrimary) return
      const target = e.target as Element
      const card = target.closest<HTMLElement>('[data-event]')
      if (!card && target.closest('button')) return
      if (card ? !onMove : !onDraw) return
      const from = spotAt(e.clientX, e.clientY)
      if (!from) return
      const p: Press = {
        pointer: e.pointerId,
        touch: e.pointerType === 'touch',
        x: e.clientX,
        y: e.clientY,
        from,
        event: card ? events.find((event) => event.id === Number(card.dataset.event)) : undefined,
        resize: target.closest('[data-resize]') !== null,
      }
      press.current = p
      if (p.touch) hold.current = window.setTimeout(() => lift(p, p.x, p.y), HOLD_MS)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const p = press.current
      if (!p || p.pointer !== e.pointerId) return
      if (!p.slot) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < SLOP) return
        // Moved before it was held, so it's a scroll.
        if (p.touch) return stop()
        return lift(p, e.clientX, e.clientY)
      }
      // Near the top or bottom of the hours, scroll to the ones out of sight.
      const scroller = grid.current
      if (scroller && spotAt(e.clientX, e.clientY)?.minute != null) {
        const { bottom } = scroller.getBoundingClientRect()
        if (e.clientY > bottom - EDGE) scroller.scrollBy({ top: 12 })
        else if (spotAt(e.clientX, e.clientY - EDGE)?.minute == null) scroller.scrollBy({ top: -12 })
      }
      dragTo(p, e.clientX, e.clientY)
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const p = press.current
      if (!p || p.pointer !== e.pointerId) return
      stop()
      if (p.slot) {
        // Letting go also counts as a click, which would open the event.
        skipClick.current = true
        if (!p.event) onDraw?.(p.slot)
        else if (!sameSlot(p.slot, slotOf(p.event))) onMove?.(p.event, p.slot)
      } else if (!p.event) onDraw?.(clickSlot(p.from))
    },
    onPointerCancel: stop,
    onClickCapture(e: MouseEvent) {
      if (!skipClick.current) return
      skipClick.current = false
      e.preventDefault()
      e.stopPropagation()
    },
    // Holding a finger down also asks for the browser's menu.
    onContextMenu(e: MouseEvent) {
      if (press.current?.touch) e.preventDefault()
    },
  }

  return { drag, handlers }
}
