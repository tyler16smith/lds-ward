import { createHash, randomBytes } from 'node:crypto'
import { CALENDAR_NAME, ON_CALENDAR, type GoogleMode } from '../shared/calendars.ts'
import { WARD_TIME_ZONE } from '../shared/time.ts'
import { stage } from './host.ts'
import { canSeal } from './seal.ts'
import { appUrl } from './twilio.ts'

/**
 * Google Calendar's API. The two permissions we ask for only let us manage calendars we made, and
 * see when someone is busy, never what they're doing.
 */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.freebusy',
]
const API = 'https://www.googleapis.com/calendar/v3'
const TOKENS = 'https://oauth2.googleapis.com/token'
const USER_INFO = 'https://openidconnect.googleapis.com/v1/userinfo'

const env = (name: string) => process.env[name]?.trim() || null

function keys() {
  const id = env('GOOGLE_CLIENT_ID')
  const secret = env('GOOGLE_CLIENT_SECRET')
  return id && secret && env('APP_URL') && canSeal() ? { id, secret } : null
}

/** A preview deployment may have a copy of the live database, so it never touches a leader's real calendar. */
export function googleMode(): GoogleMode {
  if (stage() === 'production') return keys() ? 'on' : 'off'
  return keys() && stage() === 'local' ? 'on' : 'simulated'
}

export type Tokens = { access: string; refresh: string; expiresAt: number }

/** revoked: they have to connect again. gone: that calendar or event isn't there. failed: worth trying again. */
export class GoogleError extends Error {
  readonly reason: 'revoked' | 'gone' | 'failed'
  readonly status: number
  constructor(reason: GoogleError['reason'], status: number) {
    super(`Google ${reason} (${status})`)
    this.name = `Google ${reason} (${status})`
    this.reason = reason
    this.status = status
  }
}

type Wait = { signal?: AbortSignal }
const soon = () => AbortSignal.timeout(10_000)

async function reach(url: string, init: RequestInit) {
  try {
    const res = await fetch(url, init)
    return { status: res.status, ok: res.ok, text: await res.text() }
  } catch {
    throw new GoogleError('failed', 0)
  }
}

function parse<T>(text: string, status: number): T {
  try {
    return JSON.parse(text) as T
  } catch {
    throw new GoogleError('failed', status)
  }
}

async function tokenRequest(fields: Record<string, string>, signal = soon()) {
  const key = keys()
  if (!key) throw new GoogleError('failed', 0)
  const { ok, status, text } = await reach(TOKENS, {
    method: 'POST',
    body: new URLSearchParams({ ...fields, client_id: key.id, client_secret: key.secret }),
    signal,
  })
  // Anything else, like a wrong client secret, is our mistake. Connecting again wouldn't fix it.
  if (!ok) throw new GoogleError(text.includes('invalid_grant') ? 'revoked' : 'failed', status)
  return parse<{ access_token: string; refresh_token?: string; expires_in: number; scope?: string }>(text, status)
}

async function call<T>(token: string, method: string, path: string, body?: unknown, { signal = soon() }: Wait = {}) {
  const { ok, status, text } = await reach(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  })
  if (ok) return text ? parse<T>(text, status) : null
  if (status === 404 || status === 410) throw new GoogleError('gone', status)
  // Google also answers 403 when we ask too often, or when the API isn't turned on for our app.
  // Neither says anything about the leader's calendar, so don't let them look like a real "no".
  if (status === 403 && /usageLimits|RateLimit|quotaExceeded|accessNotConfigured|SERVICE_DISABLED/i.test(text)) {
    throw new GoogleError('failed', 429)
  }
  const refused = status === 401 || (status === 403 && /insufficient(Permissions|_scope)|ACCESS_TOKEN_SCOPE/i.test(text))
  throw new GoogleError(refused ? 'revoked' : 'failed', status)
}

const callbackUrl = () => `${appUrl()}/api/calendar/google/callback`

const signInUrl = () => `${appUrl()}/api/portal/google/callback`

/** A page of Google's, and what we need to finish when they come back from it. */
function googlePage(redirect: string, scope: string[], extra: Record<string, string>) {
  const state = randomBytes(24).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  const query = new URLSearchParams({
    client_id: keys()?.id ?? '',
    redirect_uri: redirect,
    response_type: 'code',
    scope: scope.join(' '),
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...extra,
  })
  return { state, verifier, url: `https://accounts.google.com/o/oauth2/v2/auth?${query}` }
}

/** Where the leader agrees to connect their calendar. The email is only to show which account is connected. */
export const consent = () =>
  googlePage(callbackUrl(), [...GOOGLE_SCOPES, 'email'], {
    // Without both of these, Google gives no lasting token to someone who connected before.
    access_type: 'offline',
    prompt: 'select_account consent',
  })

/** Where a leader chooses the account to sign in with. We ask only for its email. */
export const signInPage = () => googlePage(signInUrl(), ['openid', 'email'], { prompt: 'select_account' })

/** The email of whoever just signed in with Google, or null if Google hasn't checked that it's theirs. */
export async function finishSignIn(code: string, verifier: string) {
  const { access_token } = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: signInUrl(),
  })
  const who = await reach(USER_INFO, { headers: { Authorization: `Bearer ${access_token}` }, signal: soon() })
  if (!who.ok) throw new GoogleError('failed', who.status)
  const { email, email_verified } = parse<{ email?: string; email_verified?: boolean }>(who.text, who.status)
  return email && email_verified === true ? email.toLowerCase() : null
}

export async function finishConsent(code: string, verifier: string) {
  const answer = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: callbackUrl(),
  })
  const granted = (answer.scope ?? '').split(' ')
  const who = await reach(USER_INFO, {
    headers: { Authorization: `Bearer ${answer.access_token}` },
    signal: soon(),
  }).catch(() => null)
  return {
    tokens: answer.refresh_token
      ? { access: answer.access_token, refresh: answer.refresh_token, expiresAt: Date.now() + answer.expires_in * 1000 }
      : null,
    email: who?.ok ? (parse<{ email?: string }>(who.text, who.status).email ?? null) : null,
    // People can untick a permission on Google's page.
    complete: GOOGLE_SCOPES.every((scope) => granted.includes(scope)),
  }
}

/** Tokens that work now. The same object back means nothing changed. */
export async function freshTokens(tokens: Tokens, { signal }: Wait = {}): Promise<Tokens> {
  if (tokens.expiresAt > Date.now() + 60_000) return tokens
  const answer = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh }, signal)
  return {
    access: answer.access_token,
    refresh: answer.refresh_token ?? tokens.refresh,
    expiresAt: Date.now() + answer.expires_in * 1000,
  }
}

/** Ends our access. */
export const revoke = (tokens: Tokens) =>
  reach('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    body: new URLSearchParams({ token: tokens.refresh }),
    signal: soon(),
  })

const calendarPath = (id: string) => `/calendars/${encodeURIComponent(id)}`

export async function createCalendar(token: string) {
  const made = await call<{ id: string }>(token, 'POST', '/calendars', {
    summary: CALENDAR_NAME,
    description: 'Kept up to date by the ward site. Move or cancel appointments there, not here.',
    timeZone: WARD_TIME_ZONE,
  })
  if (!made?.id) throw new GoogleError('failed', 0)
  return made.id
}

/** Whether a calendar we made is still there and still ours. Throws if Google doesn't say, so we never make a second one by mistake. */
export async function hasCalendar(token: string, id: string) {
  try {
    await call(token, 'GET', calendarPath(id))
    return true
  } catch (err) {
    if (err instanceof GoogleError && (err.reason === 'gone' || (err.reason === 'failed' && err.status === 403))) return false
    throw err
  }
}

const unlessGone = (err: unknown) => {
  if (!(err instanceof GoogleError && err.reason === 'gone')) throw err
}

export const deleteCalendar = (token: string, id: string) => call(token, 'DELETE', calendarPath(id)).catch(unlessGone)

/** Our own id for the event, so writing it twice changes one event. Google allows only 0-9 and a-v. */
const eventId = (appointmentId: string) => `appt${appointmentId.padStart(6, '0')}`

export async function writeEvent(
  token: string,
  calendar: string,
  id: string,
  { startsAt, endsAt, link }: { startsAt: string; endsAt: string; link: string },
) {
  const event = {
    id: eventId(id),
    summary: ON_CALENDAR.title,
    description: `${ON_CALENDAR.details}\n${link}`,
    start: { dateTime: startsAt, timeZone: WARD_TIME_ZONE },
    end: { dateTime: endsAt, timeZone: WARD_TIME_ZONE },
    // Brings the event back if it was deleted.
    status: 'confirmed',
    reminders: { useDefault: true },
  }
  const events = `${calendarPath(calendar)}/events`
  try {
    await call(token, 'PUT', `${events}/${event.id}`, event)
  } catch (err) {
    unlessGone(err)
    // Not there yet. If this says "gone" too, the whole calendar is.
    await call(token, 'POST', events, event)
  }
}

export const deleteEvent = (token: string, calendar: string, id: string) =>
  call(token, 'DELETE', `${calendarPath(calendar)}/events/${eventId(id)}`).catch(unlessGone)

/** When they're busy on their main calendar. Google leaves out anything marked "free". */
export async function readBusy(token: string, from: Date, to: Date, wait?: Wait) {
  const answer = await call<{ calendars?: { primary?: { errors?: unknown[]; busy?: { start: string; end: string }[] } } }>(
    token,
    'POST',
    '/freeBusy',
    { timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: 'primary' }] },
    wait,
  )
  const primary = answer?.calendars?.primary
  // Google can answer 200 with the error inside. Treating that as "never busy" would double-book them.
  if (!primary?.busy || primary.errors?.length) throw new GoogleError('failed', 200)
  return primary.busy.map(({ start, end }) => ({
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
  }))
}
