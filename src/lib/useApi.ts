import { useCallback, useEffect, useState } from 'react'
import type { ApiKey } from '../../shared/contract.ts'
import { api, ApiError, type RequestArgs, type Response } from './api'

export type ApiResult<T> = {
  data: T | undefined
  error: ApiError | undefined
  /** The newest answer, even if it was for an earlier request. For parts of a page that are the same in every answer. */
  last: T | undefined
  reload: () => void
}

/** Loads an endpoint when the page opens. Show the result with <Load>, which covers loading and errors. */
export function useApi<K extends ApiKey>(key: K, ...args: RequestArgs<K>): ApiResult<Response<K>> {
  const request = JSON.stringify(args)
  const [version, setVersion] = useState(0)
  const [state, setState] = useState<{ request: string; data?: Response<K>; error?: ApiError; last?: Response<K> }>({
    request,
  })

  useEffect(() => {
    let current = true
    api(key, ...(JSON.parse(request) as RequestArgs<K>)).then(
      (data) => current && setState({ request, data, last: data }),
      (error: ApiError) => current && setState((s) => ({ request, error, last: s.last })),
    )
    return () => {
      current = false
    }
  }, [key, request, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  // Never show the last request's answer for a new request.
  const { data, error } = state.request === request ? state : {}
  return { data, error, last: state.last, reload }
}
