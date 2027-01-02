import { beforeEach, describe, expect, it } from 'vitest'
import { can, ROLES } from '../shared/permissions.ts'
import { app } from '../server/app.ts'
import { rawRoutes, routes } from '../server/route.ts'
import { wardApi } from '../shared/wards.ts'
import { addAccount, call, leader, resetDatabase, signIn } from './helpers.ts'

beforeEach(resetDatabase)

const open = (key: string) => {
  const [method, path] = key.split(' ')
  return { method, path: path.replace(':id', '999999') }
}

describe('who can call what', () => {
  // Adding a public route means adding it here, so it is always a deliberate choice.
  it('keeps the list of public routes', () => {
    expect(routes.filter((r) => r.access === 'public').map((r) => r.key).sort()).toEqual([
      'DELETE /api/appointments/manage/:token',
      'DELETE /api/datenight/:id',
      'DELETE /api/rides/:id',
      'GET /api/appointments/manage/:token',
      'GET /api/appointments/slots',
      'GET /api/datenight',
      'GET /api/events',
      'GET /api/health',
      'GET /api/hegroups',
      'GET /api/home',
      'GET /api/invite/:token',
      'GET /api/leaders',
      'GET /api/photos',
      'GET /api/portal/me',
      'GET /api/rides',
      'GET /api/rsvp',
      'GET /api/sacrament',
      'GET /api/site',
      // What the survey asks, which anyone filling it out sees. Never anyone's answers.
      'GET /api/survey',
      'GET /api/texts',
      'GET /api/wards',
      'POST /api/appointments/book',
      'POST /api/datenight',
      'POST /api/datenight/:id/join',
      'POST /api/invite/:token',
      'POST /api/musical',
      'POST /api/photos',
      // A leader choosing a password. The first emails a link and never says whether there's an account; the others need it.
      'POST /api/portal/link',
      'POST /api/portal/link/check',
      'POST /api/portal/link/password',
      'POST /api/portal/login',
      'POST /api/portal/logout',
      'POST /api/prayer',
      'POST /api/rides',
      'POST /api/rides/:id/join',
      'POST /api/rsvp',
      'POST /api/survey',
      // Members sign themselves up for texts. All but the first two need the cookie that entering a code sets.
      'POST /api/texts/agree',
      'POST /api/texts/code',
      'POST /api/texts/leave',
      'POST /api/texts/report',
      'POST /api/texts/signout',
      'POST /api/texts/stop',
      'POST /api/texts/verify',
      'POST /api/wards',
      'PUT /api/appointments/manage/:token',
      'PUT /api/texts',
    ])
  })

  // These are called by a service, not a person, so each one checks who is calling in its own way.
  it('keeps the list of routes that services call, and refuses everyone else except on the ward calendar', async () => {
    expect(rawRoutes).toEqual([
      { key: 'GET /api/wards/:ward/calendar.ics', protectedBy: 'Nothing. It’s the public calendar' },
      { key: 'GET /api/calendar/ward.ics', protectedBy: 'Nothing. It’s the public calendar' },
      { key: 'GET /api/wards/:ward/manifest.webmanifest', protectedBy: 'Nothing. It’s the ward’s name' },
      { key: 'GET /api/portal/google', protectedBy: 'Nothing. It only leads to Google' },
      { key: 'GET /api/portal/google/callback', protectedBy: 'A sealed state, and Google' },
      { key: 'GET /api/calendar/google/callback', protectedBy: 'The signed-in leader and a sealed state' },
      { key: 'GET /api/calendar/feed/:token', protectedBy: 'The token, rate limited' },
      { key: 'GET /s/:token', protectedBy: 'The token, with a limit on wrong ones' },
      { key: 'GET /api/wards/:ward/contacts.vcf', protectedBy: 'Nothing. It’s the ward’s numbers' },
      { key: 'POST /api/bird/webhook', protectedBy: 'Bird’s signature' },
      { key: 'GET /api/cron/daily', protectedBy: 'CRON_SECRET' },
      { key: 'GET /api/cron/lists', protectedBy: 'CRON_SECRET' },
    ])
    const { cookie } = await leader('bishopric')
    for (const { key } of rawRoutes) {
      // Anyone can follow the ward calendar. tests/privacy.test.ts checks what it says.
      if (key.startsWith('GET /api/wards/') || key === 'GET /api/calendar/ward.ics') continue
      const { method, path } = open(key)
      // A short link that isn't one goes to a page that says so. tests/templates.test.ts checks.
      if (key.startsWith('GET /s/')) continue
      expect([401, 404, 503], key).toContain((await call(method, path)).status)
      // A leader's session isn't enough either, except where Google sends that leader back.
      if (key.includes('/google/callback')) continue
      expect([401, 404, 503], key).toContain((await call(method, path, { cookie })).status)
    }
  })

  it('has no route that skips the access helpers, except photo files', () => {
    // Each ward route answers inside a ward, and for one release at its old address too.
    const declared = new Set<string>(
      [...routes, ...rawRoutes].flatMap(({ key }) => {
        const [method, path] = key.split(' ')
        return [key, `${method} ${wardApi(path, ':ward')}`]
      }),
    )
    const extra = app.routes.filter((r) => r.method !== 'ALL').map((r) => `${r.method} ${r.path}`)
    expect(extra.filter((key) => !declared.has(key))).toEqual(['GET /api/uploads/:name'])
  })

  it('refuses every leader route without a session', async () => {
    for (const { key } of routes.filter((r) => r.access !== 'public')) {
      const { method, path } = open(key)
      expect((await call(method, path)).status, key).toBe(401)
    }
  })

  it.each(ROLES)('gives %s exactly its own permissions', async (role) => {
    const { cookie } = await leader(role)
    for (const { key, access } of routes) {
      if (access === 'public' || access === 'signed-in') continue
      const { method, path } = open(key)
      const res = await call(method, path, { cookie })
      expect(res.status === 403, `${role} ${key} -> ${res.status}`).toBe(!can(role, access))
      expect(res.status, key).toBeLessThan(500)
    }
  })

  it('locks an account to choosing a password when it must change it', async () => {
    const account = await addAccount('bishopric', { mustChangePassword: true })
    const cookie = await signIn(account.email)
    for (const { key, access } of routes) {
      if (access === 'public' || access === 'signed-in') continue
      const { method, path } = open(key)
      expect((await call(method, path, { cookie })).status, key).toBe(403)
    }
  })

  it('sends no CORS headers and no cacheable data', async () => {
    const res = await app.request('/api/leaders', { headers: { Origin: 'https://evil.example' } })
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
})
