import { createContext, useContext } from 'react'
import type { Response } from './api'
import type { ApiResult } from './useApi'

/** Who is signed in to the portal, loaded once by the layout. The user is null for everyone else. */
export type SessionRequest = ApiResult<Response<'GET /api/portal/me'>>
export type SessionUser = NonNullable<Response<'GET /api/portal/me'>['user']>
export const SessionContext = createContext<SessionRequest | undefined>(undefined)

/** Call reload() after signing in or out. */
export function useSession() {
  const request = useContext(SessionContext)
  if (!request) throw new Error('useSession needs the site layout around it.')
  return request
}
