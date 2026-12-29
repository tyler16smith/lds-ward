import type { Hono } from 'hono'
import { appUrl } from '../host.ts'
import { openLink } from '../links.ts'
import { clientAddress, isOver, limit, type Limit } from '../rate-limit.ts'
import { rawRoute } from '../route.ts'
import { wardUrl } from '../ward.ts'

/** Only wrong ones count, because a whole ward can open theirs from one building's Wi-Fi. */
const WRONG_LINKS: Limit = { max: 30, minutes: 10 }

export function registerLinkRoutes(app: Hono) {
  rawRoute(app, 'GET /s/:token', 'The token, with a limit on wrong ones', () => {}, async (c) => {
    const who = clientAddress(c)
    const found = (await isOver('short-link', who, WRONG_LINKS)) ? null : await openLink(c.req.param('token') ?? '')
    // It can lead to a private page, so no other site is told the address, and nothing keeps a copy.
    c.header('Referrer-Policy', 'no-referrer')
    c.header('Cache-Control', 'no-store')
    if (found) return c.redirect(wardUrl(found, found.path))
    await limit('short-link', who, WRONG_LINKS).catch(() => {})
    return c.redirect(`${appUrl()}/ended`)
  })
}
