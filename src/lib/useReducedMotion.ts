import { useSyncExternalStore } from 'react'

const query = () => matchMedia('(prefers-reduced-motion: reduce)')

function subscribe(onChange: () => void) {
  const list = query()
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

/** Whether the person's device asks for less motion. For motion CSS can't turn off with `motion-safe:`. */
export const useReducedMotion = () => useSyncExternalStore(subscribe, () => query().matches)
