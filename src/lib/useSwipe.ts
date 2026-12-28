import { useRef, type TouchEvent } from 'react'
import { HOLD_MS } from './useCalendarDrag'

/** How far a finger goes before it's clear which way it's headed, and before it counts as a swipe. */
const SLOP = 10
const FAR = 50

/**
 * Swiping sideways: 1 for the next one, -1 for the one before. Spread the result on the area to swipe.
 * Up and down still scrolls, and holding first is for dragging events, so neither counts.
 */
export function useSwipe(onSwipe: (by: 1 | -1) => void) {
  const touch = useRef<{ x: number; y: number; at: number; sideways?: boolean } | null>(null)
  return {
    onTouchStart(e: TouchEvent) {
      const { clientX: x, clientY: y } = e.touches[0]
      touch.current = e.touches.length === 1 ? { x, y, at: e.timeStamp } : null
    },
    onTouchMove(e: TouchEvent) {
      const t = touch.current
      if (!t || t.sideways !== undefined) return
      const across = Math.abs(e.touches[0].clientX - t.x)
      const down = Math.abs(e.touches[0].clientY - t.y)
      if (Math.max(across, down) >= SLOP) t.sideways = across > down && e.timeStamp - t.at < HOLD_MS
    },
    onTouchEnd(e: TouchEvent) {
      const t = touch.current
      touch.current = null
      const across = t ? e.changedTouches[0].clientX - t.x : 0
      if (t?.sideways && Math.abs(across) >= FAR) onSwipe(across < 0 ? 1 : -1)
    },
    onTouchCancel() {
      touch.current = null
    },
  }
}
