import type { Context, Hono } from 'hono'
import type { z } from 'zod'
import type { Api, ApiKey, SessionUser } from '../shared/contract.ts'
import { can, type Permission } from '../shared/permissions.ts'
import { FIRST_WARD, isSitePath, wardApi } from '../shared/wards.ts'
import { currentUser } from './auth.ts'
import { forbidden, idParam, readJson, unauthorized } from './http.ts'
import { clientAddress, limit, PUBLIC_WRITE_LIMIT, type Limit } from './rate-limit.ts'
import { wardAt, wardById, type Ward } from './ward.ts'

/** Every registered route and who may call it. tests/access.test.ts walks this list. */
export const routes: { key: ApiKey; access: 'public' | 'signed-in' | Permission }[] = []

type Body<K extends ApiKey> = Api[K] extends { body: infer B } ? B : never

type Args<S extends z.ZodType | undefined> = {
  c: Context
  /** The :id in the path. Reading it on a route without one is a bad request. */
  readonly id: number
  body: S extends z.ZodType ? z.output<S> : undefined
}

/** Endpoints that aren't inside a ward, like signing in. isSitePath() lists them. */
type SiteKey = Extract<
  ApiKey,
  `${string} /api/${'health' | 'wards' | 'portal/login' | 'portal/logout' | 'portal/me' | `portal/link${string}`}`
>

type Handler<K extends ApiKey, A> = (args: A) => Promise<Api[K]['res']> | Api[K]['res']

function split(key: ApiKey) {
  const at = key.indexOf(' ')
  return { method: key.slice(0, at), path: key.slice(at + 1) }
}

async function argsFor<S extends z.ZodType | undefined>(c: Context, input: S): Promise<Args<S>> {
  const body = input ? await readJson(c, input) : undefined
  return {
    c,
    body: body as Args<S>['body'],
    get id() {
      return idParam(c)
    },
  }
}

/**
 * Adds a route under /api/wards/<ward>. It also answers at its address from before there were several
 * wards, for the first one, so pages that were open during the deploy keep working. Remove that part
 * (everything about FIRST_WARD here) in a later release.
 */
function onWard(app: Hono, method: string, path: string, handle: (c: Context, ward: Ward) => Promise<Response>) {
  app.on(method, wardApi(path, ':ward'), async (c) => handle(c, await wardAt(c.req.param('ward') ?? '')))
  app.on(method, path, async (c) => handle(c, await wardAt(FIRST_WARD)))
}

/** A route anyone can call that isn't about one ward. Think twice: almost everything belongs in publicRoute. */
export function siteRoute<K extends SiteKey, S extends z.ZodType<unknown, Body<K>> | undefined = undefined>(
  app: Hono,
  key: K,
  options: { input?: S; limit?: Limit },
  handler: Handler<K, Args<S>>,
) {
  const { method, path } = split(key)
  const cap = options.limit ?? (method === 'GET' ? undefined : PUBLIC_WRITE_LIMIT)
  routes.push({ key, access: 'public' })
  app.on(method, path, async (c) => {
    if (cap) await limit(key, clientAddress(c), cap)
    return c.json((await handler(await argsFor(c, options.input as S))) as object)
  })
}

/** A route anyone can call. Anything that writes is rate limited unless it sets its own limit. */
export function publicRoute<K extends Exclude<ApiKey, SiteKey>, S extends z.ZodType<unknown, Body<K>> | undefined = undefined>(
  app: Hono,
  key: K,
  options: { input?: S; limit?: Limit },
  handler: Handler<K, Args<S> & { ward: Ward }>,
) {
  const { method, path } = split(key)
  const cap = options.limit ?? (method === 'GET' ? undefined : PUBLIC_WRITE_LIMIT)
  routes.push({ key, access: 'public' })
  onWard(app, method, path, async (c, ward) => {
    // Wards share campus Wi-Fi, so each one is counted on its own.
    if (cap) await limit(key, `${ward.id}\n${clientAddress(c)}`, cap)
    const args = await argsFor(c, options.input as S)
    // Assign rather than spread, so `id` is only checked when a handler reads it.
    return c.json((await handler(Object.assign(args, { ward }))) as object)
  })
}

/** A route for a ward's signed-in leaders whose role includes `access`. A leader in one ward is nobody in another. */
export function leaderRoute<K extends ApiKey, S extends z.ZodType<unknown, Body<K>> | undefined = undefined>(
  app: Hono,
  key: K,
  access: Permission | 'signed-in',
  options: { input?: S },
  handler: Handler<K, Args<S> & { user: SessionUser; ward: Ward }>,
) {
  const { method, path } = split(key)
  routes.push({ key, access })
  const handle = async (c: Context, asked?: Ward) => {
    const user = await currentUser(c, asked)
    if (!user) throw unauthorized('Please sign in.')
    const ward = asked ?? (await wardById(user.wardId))
    // Before anything about their role, which only counts in their own ward.
    if (user.wardId !== ward.id) throw forbidden('Your account is for a different ward.')
    if (access !== 'signed-in') {
      if (user.mustChangePassword) throw forbidden('Choose a new password first.')
      if (!can(user.role, access)) throw forbidden('Your account doesn’t have access to this.')
    }
    const args = await argsFor(c, options.input as S)
    const answer = await handler(Object.assign(args, { user, ward }))
    // A file, like a picture someone texted, goes out as it is.
    return answer instanceof Response ? answer : c.json(answer as object)
  }
  // Changing your own password is about the account, wherever you are on the site.
  if (isSitePath(path)) app.on(method, path, (c) => handle(c))
  else onWard(app, method, path, handle)
}

/** Routes that don't speak JSON, or that a service calls instead of a person. tests/access.test.ts lists them. */
export const rawRoutes: { key: string; protectedBy: string }[] = []

/** `check` refuses callers who aren't who they should be, and runs before the handler. */
export function rawRoute(
  app: Hono,
  key: `${'GET' | 'POST'} /${'api' | 's'}/${string}`,
  protectedBy: string,
  check: (c: Context) => Promise<void> | void,
  handler: (c: Context) => Promise<Response> | Response,
) {
  const [method, path] = key.split(' ')
  rawRoutes.push({ key, protectedBy })
  app.on(method, path, async (c) => {
    await check(c)
    return handler(c)
  })
}
