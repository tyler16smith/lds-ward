import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { routes } from '../server/route.ts'
import { members, portalUsers, sessions, settings, wards } from '../server/schema.ts'
import { can, ROLES } from '../shared/permissions.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { addAccount, call, json, leader, PASSWORD, resetDatabase, signIn } from './helpers.ts'

const SECOND_WARD = 'provo-ysa-999'
const OWNER = 'owner@example.com'

let profile: { email?: string; email_verified?: boolean }

beforeEach(async () => {
  await resetDatabase()
  await db.insert(wards).values({ slug: SECOND_WARD })
  const [first] = await db.select().from(settings)
  await db.insert(settings).values({ ...first, id: 2 })
  vi.stubEnv('APP_URL', 'https://ward.example')
  vi.stubEnv('GOOGLE_CLIENT_ID', 'google-id')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-secret')
  vi.stubEnv('CONNECTION_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'))
  vi.stubEnv('SITE_OWNER_EMAIL', 'Owner@Example.com')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (input: string) =>
    new Response(JSON.stringify(input.endsWith('/token') ? { access_token: 'access', expires_in: 3600 } : profile)),
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const cookieIn = (res: Response, name: string) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`))?.split(';')[0]

async function start(ward = FIRST_WARD) {
  const res = await app.request(`/api/portal/google?ward=${ward}`)
  const url = new URL(res.headers.get('location')!)
  return { url, flow: cookieIn(res, 'ward_sign_in')!, state: url.searchParams.get('state')! }
}

const finish = (query: string, flow?: string) =>
  app.request(`/api/portal/google/callback?${query}`, { headers: flow ? { Cookie: flow } : {} })

async function google(email: string, { ward = FIRST_WARD, verified = true } = {}) {
  profile = { email, email_verified: verified }
  const { flow, state } = await start(ward)
  const res = await finish(`code=abc&state=${state}`, flow)
  return { to: res.headers.get('location'), cookie: cookieIn(res, 'ward_session') }
}

describe('signing in with Google', () => {
  it('asks Google only for an email', async () => {
    const { url } = await start()
    expect(url.origin).toBe('https://accounts.google.com')
    expect(url.searchParams.get('scope')).toBe('openid email')
    expect(url.searchParams.get('redirect_uri')).toBe('https://ward.example/api/portal/google/callback')
  })

  it('signs a leader in to their own ward, wherever they started', async () => {
    await addAccount('clerk')
    const { to, cookie } = await google('Clerk@Example.com', { ward: SECOND_WARD })
    expect(to).toBe(`/${FIRST_WARD}/portal`)
    expect((await call('GET', '/api/portal/events', { cookie })).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie, ward: SECOND_WARD })).status).toBe(403)
  })

  it('refuses an email with no account, or one Google hasn’t checked', async () => {
    await addAccount('clerk')
    for (const [email, verified] of [['stranger@example.com', true], ['clerk@example.com', false], [OWNER, false]] as const) {
      const { to, cookie } = await google(email, { verified })
      expect(to).toBe(`/${FIRST_WARD}/portal?google=no-account`)
      expect(cookie).toBeUndefined()
    }
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('only finishes in the browser that started, with the same state', async () => {
    await addAccount('clerk')
    profile = { email: 'clerk@example.com', email_verified: true }
    const { flow, state } = await start()
    for (const res of [await finish(`code=abc&state=${state}`), await finish('code=abc&state=other', flow), await finish('code=abc', flow)]) {
      expect(res.headers.get('location')).toMatch(/\/portal\?google=failed$/)
      expect(cookieIn(res, 'ward_session')).toBeUndefined()
    }
    expect((await finish(`error=access_denied&state=${state}`, flow)).headers.get('location')).toMatch(/google=declined$/)
  })

  it('ends a temporary password, and the sessions it opened', async () => {
    const account = await addAccount('clerk', { mustChangePassword: true })
    const old = await signIn(account.email)
    const { cookie } = await google(account.email)
    expect((await call('GET', '/api/portal/events', { cookie })).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie: old })).status).toBe(401)
    const body = { email: account.email, password: PASSWORD }
    expect((await call('POST', '/api/portal/login', { body })).status).toBe(401)
  })

  it('is offered only when Google is set up', async () => {
    expect((await json('GET /api/portal/me')).googleSignIn).toBe(true)
    vi.stubEnv('GOOGLE_CLIENT_ID', '')
    expect((await json('GET /api/portal/me')).googleSignIn).toBe(false)
    expect((await app.request(`/api/portal/google?ward=${FIRST_WARD}`)).status).toBe(503)
  })
})

describe('the site’s owner', () => {
  const me = async (cookie: string, ward: string) =>
    ((await (await app.request(`/api/portal/me?ward=${ward}`, { headers: { Cookie: cookie } })).json()) as { user: { ward: string; role: string } | null }).user

  it('can open every ward with one sign-in, back and forth', async () => {
    const { to, cookie } = await google(OWNER, { ward: SECOND_WARD })
    expect(to).toBe(`/${SECOND_WARD}/portal`)
    for (const ward of [SECOND_WARD, FIRST_WARD, SECOND_WARD]) {
      expect(await me(cookie!, ward)).toMatchObject({ ward, role: 'site_owner' })
      const body = { name: `Sam ${ward}`, phone: '801-555-0108' }
      expect((await call('POST', '/api/portal/members', { cookie, ward, body })).status).toBe(200)
    }
    expect(await db.select().from(members).where(eq(members.wardId, 1))).toHaveLength(1)
    expect(await db.select().from(portalUsers)).toHaveLength(2)
  })

  it('may do everything except read notes to a bishop', async () => {
    const { cookie } = await google(OWNER)
    for (const { key, access } of routes) {
      if (access === 'public' || access === 'signed-in') continue
      const [method, path] = key.split(' ')
      expect((await call(method, path.replace(':id', '999999'), { cookie })).status, key).not.toBe(403)
    }
    expect(can('site_owner', 'appointment_notes')).toBe(false)
  })

  it('uses the account a bishopric gave them in that ward, and only there', async () => {
    await addAccount('bishopric', { email: OWNER })
    const { cookie } = await google(OWNER)
    expect(await me(cookie!, FIRST_WARD)).toMatchObject({ role: 'bishopric' })
    expect(await me(cookie!, SECOND_WARD)).toMatchObject({ role: 'site_owner' })
  })

  it('needs Google: a password for the same email opens one ward', async () => {
    await addAccount('bishopric', { email: OWNER })
    const cookie = await signIn(OWNER)
    expect((await call('GET', '/api/portal/events', { cookie })).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie, ward: SECOND_WARD })).status).toBe(403)
  })

  it('loses every ward when the setting changes', async () => {
    const { cookie } = await google(OWNER)
    vi.stubEnv('SITE_OWNER_EMAIL', 'someone@example.com')
    expect((await call('GET', '/api/portal/events', { cookie })).status).toBe(401)
    vi.stubEnv('SITE_OWNER_EMAIL', '')
    expect((await call('GET', '/api/portal/events', { cookie })).status).toBe(401)
  })

  it('can be several people, and taking one out ends only their sessions', async () => {
    vi.stubEnv('SITE_OWNER_EMAIL', 'Owner@Example.com, Second@Example.com,')
    const first = (await google(OWNER)).cookie!
    const second = (await google('second@example.com')).cookie!
    for (const cookie of [first, second]) {
      for (const ward of [FIRST_WARD, SECOND_WARD]) expect(await me(cookie, ward)).toMatchObject({ ward, role: 'site_owner' })
    }
    for (const email of ['', 'example.com', 'owner@example.com, second@example.com']) {
      expect((await google(email)).cookie).toBeUndefined()
    }
    vi.stubEnv('SITE_OWNER_EMAIL', OWNER)
    expect((await call('GET', '/api/portal/events', { cookie: first })).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie: second })).status).toBe(401)
  })

  it('has an account no ward can change, give out or sign in to', async () => {
    await google(OWNER)
    const [account] = await db.select().from(portalUsers)
    const { cookie } = await leader('bishopric')
    const path = `/api/portal/accounts/${account.id}`
    expect((await call('PUT', path, { cookie, body: { name: 'Mine now' } })).status).toBe(404)
    expect((await call('DELETE', path, { cookie })).status).toBe(404)
    expect((await call('POST', `${path}/invite`, { cookie })).status).toBe(404)
    const body = { name: 'New', email: 'new@example.com', role: 'site_owner' }
    expect((await call('POST', '/api/portal/accounts', { cookie, body })).status).toBe(400)
    expect(ROLES).not.toContain('site_owner')
    for (const password of ['!', PASSWORD]) {
      expect((await call('POST', '/api/portal/login', { body: { email: account.email, password } })).status).toBe(401)
    }
  })
})
