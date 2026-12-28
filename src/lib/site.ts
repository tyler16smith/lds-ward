import { createContext, useContext, useEffect } from 'react'
import type { Response } from './api'
import { pretend } from './pretend'
import type { ApiResult } from './useApi'

/** What the site is called outside a ward, and until a ward's name loads. */
export const SITE_NAME = 'ldsward.app'

/** Where anyone can read the code. */
export const CODE_URL = 'https://github.com/tyler16smith/lds-ward'

/** The Church asks for this on any site made for a calling (General Handbook 38.8.21.2). Keep it on every footer. */
export const DISCLAIMER =
  'This is not an official website of The Church of Jesus Christ of Latter-day Saints, and the Church doesn’t sponsor it.'

/** Ward details that leaders edit in the portal, loaded once by the layout. */
export type SiteRequest = ApiResult<Response<'GET /api/site'>>
export const SiteContext = createContext<SiteRequest | undefined>(undefined)

/** For <Load>, or to reload after a change. */
export function useSiteRequest() {
  const request = useContext(SiteContext)
  if (!request) throw new Error('useSiteRequest needs the site layout around it.')
  return request
}

export function usePageTitle(title?: string) {
  const name = useContext(SiteContext)?.data?.wardName ?? SITE_NAME
  useEffect(() => {
    // The demo shows two pages at once, and its tab keeps one name.
    if (pretend) return
    document.title = title ? `${title} · ${name}` : name
  }, [title, name])
}
