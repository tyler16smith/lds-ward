import { useEffect } from 'react'
import { pretend } from './pretend'
import type { ApiResult } from './useApi'

const EVERY = 15 * 1000

/**
 * Keeps a useApi() result fresh while the tab is showing. If a check fails, what was
 * already loaded stays on screen and `stale` says so, because someone may be typing.
 */
export function useLive<T>(request: ApiResult<T>): ApiResult<T> & { stale: boolean } {
  const { data, error, last, reload } = request
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') reload()
    }
    const timer = setInterval(check, EVERY)
    document.addEventListener('visibilitychange', check)
    // The demo says when something changed, so its two sides move together.
    const stop = pretend?.subscribe(reload)
    return () => {
      clearInterval(timer)
      stop?.()
      document.removeEventListener('visibilitychange', check)
    }
  }, [reload])
  // Someone who signed out needs to see that, not old texts.
  const keep = last !== undefined && error?.status !== 401 && error?.status !== 403 && error?.status !== 404
  return {
    data: data ?? (keep ? last : undefined),
    error: keep ? undefined : error,
    last,
    reload,
    stale: keep && error !== undefined,
  }
}
