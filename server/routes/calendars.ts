import { eq } from 'drizzle-orm'
import type { Context, Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { GoogleResult } from '../../shared/calendars.ts'
import { can } from '../../shared/permissions.ts'
import { after } from '../after.ts'
import { currentUser } from '../auth.ts'
import {
  connectGoogle,
  connectStandIn,
  disconnectGoogle,
  feedFile,
  feedFor,
  makeFeed,
  myCalendar,
  syncMine,
} from '../calendars.ts'
import { db } from '../db.ts'
import { consent, googleMode } from '../google.ts'
import { conflict, notFound, unauthorized, unavailable } from '../http.ts'
import { limit, type Limit } from '../rate-limit.ts'
import { leaderRoute, rawRoute } from '../route.ts'
import { calendarFeeds } from '../schema.ts'
import { seal, unseal } from '../seal.ts'
import { linkToken } from '../tokens.ts'

const ok = { ok: true } as const
const NOT_A_LEADER = 'First, someone in the bishopric has to say which leader you are, under Portal accounts.'

/** Remembers, while someone is on Google's page, that they started here. */
const FLOW_COOKIE = 'ward_google'
const FLOW_MINUTES = 10
type Flow = { state: string; verifier: string; until: number }
const flowFor = (userId: number) => `google-connect:${userId}`

/** Calendar apps ask about once an hour. Far more than that means the link has been passed around. */
const FEED_LIMIT: Limit = { max: 60, minutes: 10 }
const SYNC_LIMIT: Limit = { max: 10, minutes: 5 }

/** The signed-in leader, or null if they may not have a calendar here. */
async function leaderHere(c: Context) {
  const user = await currentUser(c)
  return user && !user.mustChangePassword && can(user.role, 'appointments') ? user : null
}

export function registerCalendarRoutes(app: Hono) {
  // Everything here is about the signed-in person's own calendar. None of it takes an id.
  leaderRoute(app, 'GET /api/portal/my-calendar', 'appointments', {}, ({ user }) => myCalendar(user))

  leaderRoute(app, 'POST /api/portal/my-calendar/google', 'appointments', {}, async ({ c, user }) => {
    if (user.leaderId === null) throw conflict(NOT_A_LEADER)
    const mode = googleMode()
    if (mode === 'off') throw unavailable('Google Calendar isn’t set up for this site yet.')
    if (mode === 'simulated') {
      await connectStandIn(user.id)
      await syncMine(user)
      return { url: null }
    }
    const { url, ...flow } = consent()
    const until = Date.now() + FLOW_MINUTES * 60 * 1000
    setCookie(c, FLOW_COOKIE, seal(flowFor(user.id), { ...flow, until } satisfies Flow), {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/api/calendar',
      maxAge: FLOW_MINUTES * 60,
      secure: process.env.VERCEL === '1' || process.env.NODE_ENV === 'production',
    })
    return { url }
  })

  leaderRoute(app, 'DELETE /api/portal/my-calendar/google', 'appointments', {}, async ({ user }) => {
    return { removed: (await disconnectGoogle(user.id)) ?? true }
  })

  leaderRoute(app, 'POST /api/portal/my-calendar/sync', 'appointments', {}, async ({ user }) => {
    await limit('calendar-sync', String(user.id), SYNC_LIMIT)
    await syncMine(user)
    return ok
  })

  leaderRoute(app, 'POST /api/portal/my-calendar/feed', 'appointments', {}, async ({ user }) => {
    if (user.leaderId === null) throw conflict(NOT_A_LEADER)
    return { url: await makeFeed(user.id, linkToken()) }
  })
  leaderRoute(app, 'DELETE /api/portal/my-calendar/feed', 'appointments', {}, async ({ user }) => {
    await db.delete(calendarFeeds).where(eq(calendarFeeds.userId, user.id))
    return ok
  })

  // Google sends the leader's browser back here.
  rawRoute(
    app,
    'GET /api/calendar/google/callback',
    'The signed-in leader and a sealed state',
    async (c) => {
      if (!(await leaderHere(c))) throw unauthorized('Sign in to the ward portal, then connect again.')
    },
    async (c) => {
      const user = await leaderHere(c)
      const back = (result: GoogleResult) =>
        c.redirect(`${user ? `/${user.ward}` : ''}/portal/my-calendar?google=${result}`)
      const cookie = getCookie(c, FLOW_COOKIE)
      deleteCookie(c, FLOW_COOKIE, { path: '/api/calendar' })
      const flow = user && cookie ? unseal<Flow>(flowFor(user.id), cookie) : null
      const { code, state, error } = c.req.query()
      // Only the browser that started this, signed in as the same person, can finish it.
      if (!user || !flow || flow.until < Date.now() || !state || state !== flow.state) return back('failed')
      if (error || !code) return back(error === 'access_denied' ? 'declined' : 'failed')
      try {
        const result = await connectGoogle(user.id, code, flow.verifier)
        if (result === 'connected') after('First calendar sync', () => syncMine(user))
        return back(result)
      } catch (err) {
        console.error(`Connecting Google failed: ${err instanceof Error ? err.name : 'unknown error'}`)
        return back('failed')
      }
    },
  )

  // A calendar app reads this, so there's no session. An unknown, replaced or released leader's link is just "not found".
  rawRoute(
    app,
    'GET /api/calendar/feed/:token',
    'The token, rate limited',
    () => {},
    async (c) => {
      const token = (c.req.param('token') ?? '').replace(/\.ics$/, '')
      const feed = await feedFor(token)
      if (!feed) throw notFound('Not found')
      await limit('calendar-feed', String(feed.userId), FEED_LIMIT)
      return c.body(await feedFile(feed), 200, {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="ward-appointments.ics"',
        'Cache-Control': 'private, max-age=300',
        'X-Robots-Tag': 'noindex',
      })
    },
  )
}
