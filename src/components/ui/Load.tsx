import type { ReactNode } from 'react'
import type { ApiResult } from '../../lib/useApi'
import { ArrowLink, Button } from './Button'
import { Notice } from './Notice'

/** Why a useApi() request failed. <Load> shows this itself. */
export function LoadError({ request: { error, reload } }: { request: ApiResult<unknown> }) {
  if (!error) return null
  if (error.status === 401) {
    return (
      <Notice>
        <p>To protect members’ privacy, only ward leaders can see this.</p>
        <ArrowLink reloadDocument to="/portal" className="mt-1 -ml-3">
          Sign in to the portal
        </ArrowLink>
      </Notice>
    )
  }
  return (
    <Notice tone="error">
      <p>{error.message}</p>
      {error.status !== 403 && (
        <Button variant="ghost" className="mt-1 -ml-3" onClick={reload}>
          Try again
        </Button>
      )}
    </Notice>
  )
}

/**
 * Shows a useApi() result, or that it failed or needs a leader to sign in. The result fades in like a page does.
 * While it loads, shows `skeleton`, which should be the same shape as the result. Keep anything that doesn't
 * depend on the request, like headings, outside, so it stays put.
 */
export function Load<T>({
  request,
  skeleton,
  children,
}: {
  request: ApiResult<T>
  skeleton: ReactNode
  children: (data: T) => ReactNode
}) {
  // `contents` keeps these wrappers out of the page's layout.
  if (request.error) return <LoadError request={request} />
  if (request.data === undefined) {
    return (
      <div role="status" className="contents">
        <span className="sr-only">Loading</span>
        <div inert className="contents">
          {skeleton}
        </div>
      </div>
    )
  }
  return <div className="contents motion-safe:*:animate-fade-in">{children(request.data)}</div>
}
