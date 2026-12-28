import { lazy, type ComponentType } from 'react'
import { loadOrReload } from './loadOrReload'

/** Use this instead of React's `lazy`, so a new deployment doesn't break tabs that are already open. */
export function lazyPage<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  return lazy(() => loadOrReload(load, window))
}
