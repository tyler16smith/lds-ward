import { useLayoutEffect, useRef, useState } from 'react'

/** How much to shrink something this size, so it fits in the element the ref is on. Never makes it bigger. */
export function useFit(width: number, height: number) {
  const room = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const element = room.current
    if (!element) return
    const measure = () => {
      // Nothing to fit while it's hidden.
      if (element.clientHeight > 0) setScale(Math.min(1, element.clientWidth / width, element.clientHeight / height))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [width, height])
  return [room, scale] as const
}
