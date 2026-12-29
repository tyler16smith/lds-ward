import { asc, eq, ne } from 'drizzle-orm'
import type { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { accountInput, accountUpdateInput, loginInput, newWardInput, passwordInput } from '../../shared/inputs.ts'
import { presidencyOf, type Role } from '../../shared/permissions.ts'
import type { SignInProblem } from '../../shared/signIn.ts'
import { sayTime, wardInstant, wardToday } from '../../shared/time.ts'
import {
  accountColumns,
  changePassword,
  currentUser,
  hashPassword,
  hasSession,
  login,
  loginWithGoogle,
  logout,
  startSession,
  userById,
} from '../auth.ts'
import { after } from '../after.ts'
import { disconnectGoogle, pushAppointments } from '../calendars.ts'
import { db } from '../db.ts'
import { finishSignIn, googleMode, signInPage } from '../google.ts'
import { secureCookies } from '../host.ts'
import { badRequest, changes, conflict, only, unauthorized, unavailable } from '../http.ts'
import { addWard, semesterOf, welcomeLetter } from '../new-ward.ts'
import { clearLimit, clientAddress, limit, LOGIN_ADDRESS_LIMIT, LOGIN_LIMIT, NEW_WARD_LIMIT, purgeLimits } from '../rate-limit.ts'
import { leaderRoute, rawRoute, siteRoute } from '../route.ts'
import { leaders, portalUsers, sessions, textThreads } from '../schema.ts'
import { seal, unseal } from '../seal.ts'
import { inWard, wardAt, type Ward } from '../ward.ts'

const ok = { ok: true } as const

/** Remembers, while someone is on Google's page, that they started here and in which ward. */
const FLOW_COOKIE = 'ward_sign_in'
const FLOW_PATH = '/api/portal/google'
const FLOW_MINUTES = 10
const FLOW = 'google-sign-in'
type Flow = { state: string; verifier: string; ward: string; until: number }

const canUseGoogle = () => googleMode() === 'on'
function mustHaveGoogle() {
  if (!canUseGoogle()) throw unavailable('Signing in with Google isn’t set up for this site yet.')
}

/** The site owner's account isn't the ward's to change. */
const wardsOwn = ne(portalUsers.role, 'site_owner')

/**
 * An account can only be one of its own ward's leaders. A presidency's can only be one of that presidency's,
 * or it could put the bishop's appointments on its calendar.
 */
async function mustFit(ward: Ward, role: Role, leaderId: number | null | undefined) {
  if (!leaderId) return
  const leader = only(
    await db
      .select({ organization: leaders.organization })
      .from(leaders)
      .where(inWard(leaders, ward, eq(leaders.id, leaderId))),
    'That leader no longer exists.',
  )
  const presidency = presidencyOf(role)
  if (presidency && leader.organization !== presidency) {
    throw badRequest('That leader isn’t in this presidency. Choose their presidency under Leaders and callings first.')
  }
}

/** "172nd Ward" from "Provo YSA 172nd Ward", for the menu. A name that doesn't end that way is used whole. */
const shortNameOf = (wardName: string) => (/\d+(st|nd|rd|th)? (ward|branch)$/i.exec(wardName)?.[0] ?? wardName).slice(0, 40).trim()

export function registerAccountRoutes(app: Hono) {
  siteRoute(app, 'POST /api/wards', { input: newWardInput, limit: NEW_WARD_LIMIT }, async ({ c, body }) => {
    const sacrament = wardInstant(wardToday(), body.sacramentTime)
    const { userId } = await addWard({
      slug: body.slug,
      settings: {
        wardName: body.wardName,
        shortName: shortNameOf(body.wardName),
        stakeName: body.stakeName,
        city: body.city,
        tagline: 'Welcome to our ward',
        sacramentTime: sayTime(sacrament),
        secondHourTime: sayTime(new Date(sacrament.getTime() + 60 * 60 * 1000)),
        address: body.address,
        mapsQuery: body.address,
        semester: semesterOf(wardToday()),
        welcomeLetter: welcomeLetter(body.wardName),
      },
      account: { name: body.name, email: body.email, password: body.password },
      ownPassword: true,
    })
    await startSession(c, userId)
    return { user: await userById(userId) }
  })

  siteRoute(app, 'POST /api/portal/login', { input: loginInput, limit: LOGIN_ADDRESS_LIMIT }, async ({ c, body }) => {
    const who = `${body.email.toLowerCase()}\n${clientAddress(c)}`
    await limit('login', who, LOGIN_LIMIT)
    const user = await login(c, body.email, body.password)
    if (!user) throw unauthorized('Invalid email or password')
    await clearLimit('login', who)
    await purgeLimits()
    return { user }
  })

  siteRoute(app, 'POST /api/portal/logout', {}, async ({ c }) => {
    await logout(c)
    return ok
  })

  siteRoute(app, 'GET /api/portal/me', {}, async ({ c }) => {
    const slug = c.req.query('ward')
    const ward = slug && hasSession(c) ? await wardAt(slug) : undefined
    return { user: await currentUser(c, ward), googleSignIn: canUseGoogle() }
  })

  rawRoute(app, 'GET /api/portal/google', 'Nothing. It only leads to Google', mustHaveGoogle, async (c) => {
    const ward = await wardAt(c.req.query('ward') ?? '')
    const { url, ...flow } = signInPage()
    const until = Date.now() + FLOW_MINUTES * 60 * 1000
    setCookie(c, FLOW_COOKIE, seal(FLOW, { ...flow, ward: ward.slug, until } satisfies Flow), {
      httpOnly: true,
      sameSite: 'Lax',
      path: FLOW_PATH,
      maxAge: FLOW_MINUTES * 60,
      secure: secureCookies(),
    })
    return c.redirect(url)
  })

  // Google sends the leader's browser back here.
  rawRoute(app, 'GET /api/portal/google/callback', 'A sealed state, and Google', mustHaveGoogle, async (c) => {
    const cookie = getCookie(c, FLOW_COOKIE)
    deleteCookie(c, FLOW_COOKIE, { path: FLOW_PATH })
    const flow = cookie ? unseal<Flow>(FLOW, cookie) : null
    const back = (problem: SignInProblem) => c.redirect(`${flow ? `/${flow.ward}` : ''}/portal?google=${problem}`)
    const { code, state, error } = c.req.query()
    // Only the browser that started this can finish it, or a link could sign someone in to another person's account.
    if (!flow || flow.until < Date.now() || !state || state !== flow.state) return back('failed')
    if (error || !code) return back(error === 'access_denied' ? 'declined' : 'failed')
    await limit('google-login', clientAddress(c), LOGIN_ADDRESS_LIMIT)
    try {
      const email = await finishSignIn(code, flow.verifier)
      const user = email && (await loginWithGoogle(c, email, await wardAt(flow.ward)))
      return user ? c.redirect(`/${user.ward}/portal`) : back('no-account')
    } catch (err) {
      console.error(`Signing in with Google failed: ${err instanceof Error ? err.name : 'unknown error'}`)
      return back('failed')
    }
  })

  leaderRoute(app, 'POST /api/portal/password', 'signed-in', { input: passwordInput }, async ({ c, body, user }) => {
    await limit('password', String(user.id), LOGIN_LIMIT)
    if (body.newPassword === body.currentPassword) throw badRequest('Choose a password you haven’t used here.')
    if (!(await changePassword(c, user.id, body.currentPassword, body.newPassword))) {
      throw badRequest('Your current password is wrong.')
    }
    return ok
  })

  leaderRoute(app, 'GET /api/portal/accounts', 'accounts', {}, ({ ward }) =>
    db.select(accountColumns).from(portalUsers).where(inWard(portalUsers, ward)).orderBy(asc(portalUsers.name)),
  )

  leaderRoute(app, 'POST /api/portal/accounts', 'accounts', { input: accountInput }, async ({ body, ward }) => {
    const { password, ...account } = body
    await mustFit(ward, account.role, account.leaderId)
    const rows = await db
      .insert(portalUsers)
      .values({ ...account, wardId: ward.id, passwordHash: await hashPassword(password), mustChangePassword: true })
      .onConflictDoNothing({ target: portalUsers.email })
      .returning(accountColumns)
    // It may be in another ward. Say no more than that it's taken.
    if (rows.length === 0) throw conflict('That email already has an account.')
    return rows[0]
  })

  // Leaders can't change or remove their own account here, so someone with
  // access to this page always remains.
  leaderRoute(
    app,
    'PUT /api/portal/accounts/:id',
    'accounts',
    { input: accountUpdateInput.partial() },
    async ({ id, body, user, ward }) => {
      if (id === user.id && (body.role !== undefined || body.password !== undefined)) {
        throw badRequest('Ask another leader to change your role. You can change your own password from your account.')
      }
      const { password, ...rest } = body
      if (rest.role !== undefined || rest.leaderId !== undefined) {
        const now = only(await db.select().from(portalUsers).where(inWard(portalUsers, ward, eq(portalUsers.id, id))))
        await mustFit(ward, rest.role ?? now.role, rest.leaderId === undefined ? now.leaderId : rest.leaderId)
      }
      const values = password
        ? { ...rest, passwordHash: await hashPassword(password), mustChangePassword: true }
        : rest
      only(
        await db
          .update(portalUsers)
          .set(changes(values))
          .where(inWard(portalUsers, ward, eq(portalUsers.id, id), wardsOwn))
          .returning({ id: portalUsers.id }),
      )
      // They may not be able to open those conversations now.
      if (rest.role !== undefined) await db.update(textThreads).set({ assignedTo: null }).where(inWard(textThreads, ward, eq(textThreads.assignedTo, id)))
      if (password) await db.delete(sessions).where(eq(sessions.userId, id))
      // A different leader means different appointments on their calendar.
      if (body.leaderId !== undefined) after('Updating calendars', () => pushAppointments({ userId: id }))
      return ok
    },
  )

  leaderRoute(app, 'DELETE /api/portal/accounts/:id', 'accounts', {}, async ({ id, user, ward }) => {
    if (id === user.id) throw badRequest('You can’t remove your own account.')
    only(
      await db.select({ id: portalUsers.id }).from(portalUsers).where(inWard(portalUsers, ward, eq(portalUsers.id, id), wardsOwn)),
    )
    // While we still can. Otherwise our calendar would stay in their Google account, never changing.
    await disconnectGoogle(id)
    only(await db.delete(portalUsers).where(inWard(portalUsers, ward, eq(portalUsers.id, id))).returning({ id: portalUsers.id }))
    return ok
  })

  leaderRoute(app, 'POST /api/portal/accounts/:id/restore', 'accounts', {}, async ({ id, ward }) => {
    only(
      await db
        .update(portalUsers)
        .set({ releasedAt: null })
        .where(inWard(portalUsers, ward, eq(portalUsers.id, id), wardsOwn))
        .returning({ id: portalUsers.id }),
    )
    return ok
  })
}
