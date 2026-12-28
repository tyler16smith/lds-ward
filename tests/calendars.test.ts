import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settled } from '../server/after.ts'
import { planFor, pushAppointments } from '../server/calendars.ts'
import { dailyJob } from '../server/daily.ts'
import { db } from '../server/db.ts'
import { GOOGLE_SCOPES } from '../server/google.ts'
import {
  appointmentTypeLeaders,
  appointmentTypes,
  googleCalendars,
  leaderHours,
  leaders,
  portalUsers,
} from '../server/schema.ts'
import { seal, unseal } from '../server/seal.ts'
import { addDays, wardInstant, wardToday } from '../shared/time.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { addAccount, call, json, resetDatabase, signIn } from './helpers.ts'

type Event = { id: string; summary: string; description: string; start: { dateTime: string }; end: { dateTime: string } }

/** Enough of Google to connect, keep calendars and answer when someone is busy. */
function fakeGoogle() {
  const state = {
    calendars: new Map<string, Map<string, Event>>(),
    busy: [] as { start: string; end: string }[],
    scope: [...GOOGLE_SCOPES, 'email'].join(' '),
    email: 'pat@example.com',
    revoked: false,
    /** Answers every calendar request with this instead. */
    broken: null as (() => Response | Promise<Response>) | null,
    expiresIn: 3600,
    challenge: '',
    calls: [] as string[],
    revokedTokens: 0,
    made: 0,
    /** Holds the next event write until this resolves, as a slow network would. */
    hold: null as Promise<void> | null,
  }
  const answer = (body: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status })
  const fake = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const method = init.method ?? 'GET'
    const path = url.pathname.replace('/calendar/v3', '')
    state.calls.push(`${method} ${path}`)
    if (state.hold && path.includes('/events') && method !== 'DELETE') {
      const held = state.hold
      state.hold = null
      await held
    }
    if (url.pathname === '/revoke') return ((state.revokedTokens += 1), answer({}))
    if (url.pathname === '/token') {
      const fields = init.body as URLSearchParams
      if (state.revoked) return answer({ error: 'invalid_grant' }, 400)
      if (fields.get('client_secret') !== 'google-secret') return answer({ error: 'invalid_client' }, 401)
      return answer({ access_token: 'access', refresh_token: 'refresh', expires_in: state.expiresIn, scope: state.scope })
    }
    if (url.pathname.endsWith('/userinfo')) return answer({ email: state.email })
    if (state.broken) return state.broken()
    if (state.revoked) return answer({}, 401)
    const body = init.body ? (JSON.parse(String(init.body)) as Event) : null
    if (path === '/freeBusy') return answer({ calendars: { primary: { busy: state.busy } } })
    if (path === '/calendars') {
      const id = `ward${++state.made}@group.calendar.google.com`
      state.calendars.set(id, new Map())
      return answer({ id })
    }
    const [, , calendarId, , eventId] = path.split('/').map(decodeURIComponent)
    const events = state.calendars.get(calendarId)
    if (!events) return answer({}, 404)
    if (!path.includes('/events')) {
      if (method === 'DELETE') state.calendars.delete(calendarId)
      return answer({ id: calendarId }, method === 'DELETE' ? 204 : 200)
    }
    if (method === 'POST') return (events.set(body!.id, body!), answer(body))
    if (!events.has(eventId)) return answer({}, 404)
    if (method === 'DELETE') return (events.delete(eventId), answer(null, 204))
    return (events.set(eventId, body!), answer(body))
  }
  vi.stubGlobal('fetch', fake)
  /** Start times on every ward calendar. */
  const times = () => [...state.calendars.values()].flatMap((c) => [...c.values()].map((e) => e.start.dateTime)).sort()
  return { state, times }
}

const tomorrow = addDays(wardToday(), 1)
const day = addDays(wardToday(), 2)
const at = (clock: string, date = day) => wardInstant(date, clock)
const span = (from: string, to: string) => ({ start: at(from).toISOString(), end: at(to).toISOString() })

let google: ReturnType<typeof fakeGoogle>
let cookie = ''
let userId = 0
let pat = 0
let kim = 0

beforeEach(async () => {
  await resetDatabase()
  vi.stubEnv('APP_URL', 'https://ward.example')
  vi.stubEnv('GOOGLE_CLIENT_ID', 'google-id')
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-secret')
  vi.stubEnv('CONNECTION_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  google = fakeGoogle()
  const rows = await db
    .insert(leaders)
    .values([
      { wardId: 1, name: 'Pat Lee', calling: 'Bishop', takesAppointments: true },
      { wardId: 1, name: 'Kim Ray', calling: '1st Counselor', takesAppointments: true, sortOrder: 1 },
    ])
    .returning()
  ;[pat, kim] = rows.map((l) => l.id)
  await db.insert(appointmentTypes).values({ wardId: 1, slug: 'tithing', name: 'Tithing Declaration', minutes: 30 })
  await db.insert(appointmentTypeLeaders).values([{ wardId: 1, typeId: 1, leaderId: pat }, { wardId: 1, typeId: 1, leaderId: kim }])
  const everyDay = [0, 1, 2, 3, 4, 5, 6]
  await db.insert(leaderHours).values(everyDay.map((weekday) => ({ wardId: 1, leaderId: pat, weekday, starts: '13:00', ends: '15:00' })))
  const account = await addAccount('bishopric', { leaderId: pat })
  userId = account.id
  cookie = await signIn(account.email)
})
afterEach(async () => {
  await settled()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const START = 'POST /api/portal/my-calendar/google'
const row = async () => (await db.select().from(googleCalendars).where(eq(googleCalendars.userId, userId))).at(0)!
const mine = () => json('GET /api/portal/my-calendar', { cookie })

async function start(who = cookie) {
  const res = await call('POST', START.slice(5), { cookie: who })
  const { url } = (await res.json()) as { url: string }
  const flow = res.headers.get('set-cookie')!.split(';')[0]
  return { url: new URL(url), flow }
}
const finish = async (query: Record<string, string>, cookies: string) =>
  (await call('GET', `/api/calendar/google/callback?${new URLSearchParams(query)}`, { cookie: cookies })).headers.get('location')

async function connect() {
  const { url, flow } = await start()
  const where = await finish({ code: 'code', state: url.searchParams.get('state')! }, `${cookie}; ${flow}`)
  await settled()
  return where
}

const book = (clock: string, extra: object = {}) =>
  call('POST', '/api/appointments/book', {
    body: { typeId: 1, startsAt: at(clock).toISOString(), name: 'Taylor Jones', phone: '801-555-0100', notes: 'Private worry', ...extra },
  })
const openClocks = async () =>
  (await json('GET /api/appointments/slots')).times
    .filter((t) => t.startsAt.slice(0, 10) === at('13:00').toISOString().slice(0, 10))
    .map((t) => t.startsAt)

describe('connecting Google', () => {
  it('asks only for its own calendar, busy times and the email', async () => {
    const { url } = await start()
    expect(url.origin).toBe('https://accounts.google.com')
    expect(url.searchParams.get('scope')!.split(' ')).toEqual([...GOOGLE_SCOPES, 'email'])
    expect(url.searchParams.get('redirect_uri')).toBe('https://ward.example/api/calendar/google/callback')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  })

  it('connects, makes a calendar and keeps the tokens sealed', async () => {
    expect(await connect()).toBe(`/${FIRST_WARD}/portal/my-calendar?google=connected`)
    expect(google.state.calendars.size).toBe(1)
    const saved = await row()
    expect(JSON.stringify(saved)).not.toContain('refresh')
    expect(unseal(`google-calendar:${userId}`, saved.sealedTokens!)).toMatchObject({ refresh: 'refresh' })
    const shown = await mine()
    expect(shown.google).toMatchObject({ email: 'pat@example.com', revoked: false, waiting: 0, simulated: false })
    expect(JSON.stringify(shown)).not.toContain(saved.sealedTokens)
  })

  it('refuses a callback that this person’s browser didn’t start', async () => {
    const { url, flow } = await start()
    const state = url.searchParams.get('state')!
    expect(await finish({ code: 'x', state }, cookie)).toMatch(/failed/)
    expect(await finish({ code: 'x', state: 'other' }, `${cookie}; ${flow}`)).toMatch(/failed/)
    const other = await addAccount('secretary', { leaderId: kim })
    expect(await finish({ code: 'x', state }, `${await signIn(other.email)}; ${flow}`)).toMatch(/failed/)
    expect((await call('GET', `/api/calendar/google/callback?code=x&state=${state}`, { cookie: flow })).status).toBe(401)
    expect(await db.select().from(googleCalendars)).toEqual([])
  })

  it('explains when someone says no or unticks a permission', async () => {
    const first = await start()
    const declined = { error: 'access_denied', state: first.url.searchParams.get('state')! }
    expect(await finish(declined, `${cookie}; ${first.flow}`)).toMatch(/declined/)
    google.state.scope = GOOGLE_SCOPES[0]
    expect(await connect()).toMatch(/permissions/)
    expect(await db.select().from(googleCalendars)).toEqual([])
  })

  it('needs to know which leader someone is', async () => {
    await db.update(portalUsers).set({ leaderId: null })
    expect((await call('POST', START.slice(5), { cookie })).status).toBe(409)
    expect((await call('POST', '/api/portal/my-calendar/feed', { cookie })).status).toBe(409)
  })

  it('keeps the same calendar when the same account connects again, and starts over for another', async () => {
    await connect()
    await connect()
    expect(google.state.made).toBe(1)
    google.state.email = 'new@example.com'
    await connect()
    expect(google.state.made).toBe(2)
  })
})

describe('appointments on Google', () => {
  it('follow every booking, move and cancel, and say nothing about the member', async () => {
    await connect()
    const { manageToken } = (await (await book('13:00', { leaderId: pat })).json()) as { manageToken: string }
    await settled()
    expect(google.times()).toEqual([at('13:00').toISOString()])
    const sent = JSON.stringify([...google.state.calendars.values()].flatMap((c) => [...c.values()]))
    expect(sent).toContain('Ward appointment')
    for (const secret of ['Taylor', 'Jones', '555', 'Tithing', 'worry', manageToken]) expect(sent).not.toContain(secret)

    const path = `/api/appointments/manage/${manageToken}`
    expect((await call('PUT', path, { body: { startsAt: at('14:00').toISOString() } })).status).toBe(200)
    await settled()
    expect(google.times()).toEqual([at('14:00').toISOString()])
    await call('DELETE', path)
    await settled()
    expect(google.times()).toEqual([])
  })

  it('leave when a leader’s appointment moves to someone else', async () => {
    await connect()
    await book('13:00', { leaderId: pat })
    await settled()
    const body = { leaderId: kim, startsAt: at('13:00').toISOString(), notify: false }
    expect((await call('PUT', '/api/portal/appointments/1', { cookie, body })).status).toBe(200)
    await settled()
    expect(google.times()).toEqual([])
  })

  it('end up right when many changes land at once', async () => {
    await connect()
    const clocks = ['13:00', '13:30', '14:00', '14:30']
    const booked = await Promise.all(clocks.map((clock) => book(clock, { leaderId: pat })))
    const tokens = await Promise.all(booked.map(async (res) => ((await res.json()) as { manageToken: string }).manageToken))
    await Promise.all(tokens.slice(0, 2).map((token) => call('DELETE', `/api/appointments/manage/${token}`)))
    await Promise.all([pushAppointments(), pushAppointments(), pushAppointments()])
    await settled()
    expect(google.times()).toEqual([at('14:00').toISOString(), at('14:30').toISOString()])
    expect((await mine()).google?.waiting).toBe(0)
  })

  it('don’t go back to an old time when a slow write finishes last', async () => {
    await connect()
    let release = () => {}
    google.state.hold = new Promise((done) => (release = done))
    const { manageToken } = (await (await book('13:00', { leaderId: pat })).json()) as { manageToken: string }
    // The first write is on its way to Google when the appointment moves.
    await vi.waitFor(() => expect(google.state.hold).toBeNull())
    await call('PUT', `/api/appointments/manage/${manageToken}`, { body: { startsAt: at('14:00').toISOString() } })
    await new Promise((done) => setTimeout(done, 150))
    release()
    await settled()
    expect(google.times()).toEqual([at('14:00').toISOString()])
  })

  it('never hold up a booking, and catch up after Google comes back', async () => {
    await connect()
    google.state.broken = () => new Response('{}', { status: 500 })
    expect((await book('13:00', { leaderId: pat })).status).toBe(200)
    await settled()
    expect((await mine()).google).toMatchObject({ waiting: 1, revoked: false })
    google.state.broken = null
    expect((await dailyJob()).failed).toEqual([])
    expect(google.times()).toEqual([at('13:00').toISOString()])
  })

  it('get a new calendar if the leader deleted ours', async () => {
    await connect()
    await book('13:00', { leaderId: pat })
    await settled()
    google.state.calendars.clear()
    await book('14:00', { leaderId: pat })
    await settled()
    expect(google.times()).toEqual([at('13:00').toISOString(), at('14:00').toISOString()])
    google.state.calendars.clear()
    // Nothing changed here, but Sync now still notices.
    await call('POST', '/api/portal/my-calendar/sync', { cookie })
    expect(google.times()).toHaveLength(2)
    expect(google.state.calendars.size).toBe(1)
  })

  it('get only one calendar when several bookings find it missing', async () => {
    await connect()
    google.state.calendars.clear()
    await db.update(googleCalendars).set({ calendarId: null, written: {} })
    await Promise.all(['13:00', '13:30', '14:00'].map((clock) => book(clock, { leaderId: pat })))
    await settled()
    expect(google.state.calendars.size).toBe(1)
    expect(google.times()).toHaveLength(3)
  })

  it('don’t get a second calendar while Google is down', async () => {
    await connect()
    const limited = '{"error":{"code":403,"errors":[{"domain":"usageLimits","reason":"rateLimitExceeded"}]}}'
    for (const [status, body] of [[503, '{}'], [403, limited]] as const) {
      // Refuses only the question, so a wrong answer to it would go on to make a calendar.
      google.state.broken = () => {
        google.state.broken = null
        return new Response(body, { status })
      }
      await pushAppointments({ check: true })
    }
    google.state.broken = null
    await call('POST', '/api/portal/my-calendar/sync', { cookie })
    expect(google.state.made).toBe(1)
  })

  it('works out only what changed', () => {
    expect(planFor({ 1: 'a', 2: 'b', 3: 'c' }, { 1: 'a', 2: '', 4: 'd' })).toEqual({
      write: [['2', 'b'], ['3', 'c']],
      remove: ['4'],
    })
  })
})

describe('busy times', () => {
  it('close those times to members, and are read again just before booking', async () => {
    google.state.busy = [span('13:00', '13:45')]
    await connect()
    expect(await openClocks()).toEqual([at('14:00'), at('14:30')].map((d) => d.toISOString()))
    // Something new, too recent for the page to know.
    google.state.busy = [span('14:00', '14:30')]
    expect((await book('14:00')).status).toBe(409)
    expect((await book('14:30')).status).toBe(200)
  })

  it('aren’t asked for on every visit', async () => {
    await connect()
    const asked = () => google.state.calls.filter((c) => c.endsWith('/freeBusy')).length
    const before = asked()
    await openClocks()
    await openClocks()
    expect(asked()).toBe(before)
    await db.update(googleCalendars).set({ busyAskedAt: new Date(Date.now() - 6 * 60_000) })
    await Promise.all([openClocks(), openClocks(), openClocks()])
    expect(asked()).toBe(before + 1)
  })

  it('fall back to what we last knew when Google fails or hides an error in a good answer', async () => {
    google.state.busy = [span('13:00', '14:00')]
    await connect()
    for (const broken of [
      () => new Response('{}', { status: 500 }),
      () => new Response(JSON.stringify({ calendars: { primary: { errors: [{ reason: 'internalError' }], busy: [] } } })),
      () => Promise.reject(new Error('timeout')),
    ]) {
      google.state.broken = broken
      expect((await book('13:00')).status).toBe(409)
    }
    expect((await book('14:00')).status).toBe(200)
  })

  it('show leaders a warning, never a reason', async () => {
    google.state.busy = [span('13:00', '14:00')]
    await connect()
    const { away } = await json('GET /api/portal/appointments', { cookie })
    expect(away).toEqual([{ leaderId: pat, startsAt: at('13:00').toISOString(), endsAt: at('14:00').toISOString() }])
  })

  it('are never public', async () => {
    google.state.busy = [span('13:00', '14:00')]
    await connect()
    expect(JSON.stringify(await json('GET /api/appointments/slots'))).not.toMatch(/away|busy|google/i)
  })
})

describe('losing access', () => {
  it('tells the leader and secretaries, and connecting again fixes it', async () => {
    google.state.busy = [span('13:00', '14:00')]
    await connect()
    google.state.revoked = true
    expect((await book('14:00')).status).toBe(200)
    await settled()
    expect((await mine()).google).toMatchObject({ revoked: true, waiting: 1 })
    expect((await json('GET /api/portal/appointments', { cookie })).disconnected).toEqual(['Pat Lee'])
    // What we last knew still counts.
    expect((await book('13:00')).status).toBe(409)
    google.state.revoked = false
    await connect()
    expect((await mine()).google).toMatchObject({ revoked: false, waiting: 0 })
    expect(google.state.made).toBe(1)
    expect(google.times()).toEqual([at('14:00').toISOString()])
  })

  it('doesn’t blame the leader for our own setup mistakes', async () => {
    google.state.expiresIn = 0
    await connect()
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'wrong')
    await call('POST', '/api/portal/my-calendar/sync', { cookie })
    google.state.expiresIn = 3600
    expect((await mine()).google?.revoked).toBe(false)
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'google-secret')
    google.state.broken = () => new Response('{"error":{"status":"PERMISSION_DENIED","message":"accessNotConfigured"}}', { status: 403 })
    await call('POST', '/api/portal/my-calendar/sync', { cookie })
    expect((await mine()).google?.revoked).toBe(false)
  })

  it('disconnecting removes our calendar and access, or says it couldn’t', async () => {
    await connect()
    const drop = () => json('DELETE /api/portal/my-calendar/google', { cookie })
    expect(await drop()).toEqual({ removed: true })
    expect(google.state.calendars.size).toBe(0)
    expect(google.state.revokedTokens).toBe(1)
    await connect()
    google.state.broken = () => new Response('{}', { status: 500 })
    expect(await drop()).toEqual({ removed: false })
    expect(await db.select().from(googleCalendars)).toEqual([])
  })

  it('removing an account takes the calendar with it', async () => {
    await connect()
    const admin = await addAccount('bishopric', { email: 'other@example.com' })
    const res = await call('DELETE', `/api/portal/accounts/${userId}`, { cookie: await signIn(admin.email) })
    expect(res.status).toBe(200)
    expect(google.state.calendars.size).toBe(0)
  })

  it('stops when someone’s role can’t see appointments any more', async () => {
    google.state.busy = [span('13:00', '14:00')]
    await connect()
    const { url } = await json('POST /api/portal/my-calendar/feed', { cookie })
    await db.update(portalUsers).set({ role: 'activities' })
    const before = google.state.calls.length
    expect((await book('13:00')).status).toBe(200)
    await settled()
    expect(google.state.calls.length).toBe(before)
    expect((await call('GET', new URL(url).pathname)).status).toBe(404)
  })
})

describe('without Google’s keys', () => {
  it('connects a stand-in, and only outside the live site', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', '')
    expect(await json(START, { cookie })).toEqual({ url: null })
    expect(google.state.calls).toEqual([])
    expect((await mine()).google).toMatchObject({ simulated: true, waiting: 0 })
    expect((await json('GET /api/portal/appointments', { cookie })).away).toMatchObject([
      { startsAt: at('13:30', tomorrow).toISOString() },
    ])
    vi.stubEnv('VERCEL_ENV', 'production')
    expect((await call('POST', START.slice(5), { cookie })).status).toBe(503)
  })

  it('a preview with a copy of the live database leaves real calendars alone', async () => {
    await connect()
    vi.stubEnv('VERCEL_ENV', 'preview')
    const before = google.state.calls.length
    await book('13:00', { leaderId: pat })
    await settled()
    await call('POST', '/api/portal/my-calendar/sync', { cookie })
    expect(google.state.calls.length).toBe(before)
    expect((await mine()).google?.waiting).toBe(1)
  })
})

describe('the private link', () => {
  const make = async () => new URL((await json('POST /api/portal/my-calendar/feed', { cookie })).url)

  it('gives a calendar app the times and nothing else', async () => {
    await book('13:00', { leaderId: pat })
    await book('13:00', { leaderId: kim })
    const { pathname } = await make()
    expect((await mine()).feed?.lastReadAt).toBeNull()
    const res = await call('GET', pathname)
    expect(res.headers.get('content-type')).toContain('text/calendar')
    const file = await res.text()
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(file).toContain(`DTSTART:${at('13:00').toISOString().replace(/[-:]|\.\d{3}/g, '')}`)
    expect(file).toContain('SUMMARY:Ward appointment')
    for (const secret of ['Taylor', '801-555', 'Tithing', 'worry']) expect(file).not.toContain(secret)
    expect((await mine()).feed?.lastReadAt).not.toBeNull()
  })

  it('is saved only as a hash, and a new one turns off the old', async () => {
    const first = await make()
    const token = first.pathname.split('/').at(-1)!.replace('.ics', '')
    expect(JSON.stringify(await mine())).not.toContain(token)
    const second = await make()
    expect((await call('GET', first.pathname)).status).toBe(404)
    expect((await call('GET', second.pathname)).status).toBe(200)
    await call('DELETE', '/api/portal/my-calendar/feed', { cookie })
    expect((await call('GET', second.pathname)).status).toBe(404)
  })

  it('slows down a link that’s been passed around', async () => {
    const { pathname } = await make()
    const answers = await Promise.all(Array.from({ length: 61 }, () => call('GET', pathname)))
    expect(answers.filter((res) => res.status === 429)).toHaveLength(1)
  })
})

it('sealed values open only for what they were sealed for', () => {
  const sealed = seal('google-calendar:1', { refresh: 'secret' })
  expect(sealed).not.toContain('secret')
  expect(unseal('google-calendar:1', sealed)).toEqual({ refresh: 'secret' })
  expect(unseal('google-calendar:2', sealed)).toBeNull()
  expect(unseal('google-calendar:1', `${sealed.slice(0, -4)}AAAA`)).toBeNull()
  vi.stubEnv('CONNECTION_ENCRYPTION_KEY', Buffer.alloc(32, 8).toString('base64'))
  expect(unseal('google-calendar:1', sealed)).toBeNull()
})
