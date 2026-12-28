import type { TextMedia } from '../shared/contract.ts'
import { toMobile, type TextingMode } from '../shared/texting.ts'
import { stage } from './host.ts'

const env = (name: string) => process.env[name]?.trim() || null
const isProduction = () => stage() === 'production'

/** The site's address, with no slash at the end. Never taken from a request, which could make it up. */
export function appUrl() {
  const url = env('APP_URL')?.replace(/\/+$/, '')
  return url ?? (isProduction() ? null : 'http://localhost:5173')
}

function keys() {
  const account = env('TWILIO_ACCOUNT_SID')
  const token = env('TWILIO_AUTH_TOKEN')
  const service = env('TWILIO_MESSAGING_SERVICE_SID')
  return account && token && service && env('APP_URL') ? { account, token, service } : null
}

export const hasKeys = () => keys() !== null

const testNumbers = () => env('TEXTING_TEST_NUMBERS')

/** What Twilio's settings allow, for the one ward that has texting. */
function serviceMode(): TextingMode {
  if (!isProduction()) return keys() ? 'test' : 'simulated'
  if (!keys()) return 'off'
  return testNumbers() ? 'test' : 'on'
}

/** Whether a ward can text. We have one number, so it's off everywhere but the ward that number belongs to. */
export type Texting = { texting: boolean }
export const textingMode = (ward: Texting): TextingMode => (ward.texting ? serviceMode() : 'off')

/** The real site, while texting is being tried out. Members' records are real, so nothing is pretended: other numbers are refused. */
const isTrial = (ward: Texting) => isProduction() && textingMode(ward) === 'test'

/** Why this number can't be texted while we're testing, or null. */
export const whyNotInTest = (ward: Texting, mobile: string | null) =>
  mobile !== null && isTrial(ward) && !isReal(mobile) ? ('testing' as const) : null

/** Whether this ward's texts to this number are sent, or saved as if they were. */
export const canText = (ward: Texting, mobile: string) => textingMode(ward) !== 'off' && whyNotInTest(ward, mobile) === null

/** Whether the public is offered texts. Not during a test, because most people wouldn't get them. */
export const offersTexts = (ward: Texting) => textingMode(ward) !== 'off' && !isTrial(ward)

/** Whether a text to this number is really sent. canText() says whether the ward may. */
export function isReal(mobile: string) {
  const mode = serviceMode()
  if (mode !== 'test') return mode === 'on'
  return (testNumbers() ?? '').split(',').some((number) => toMobile(number) === mobile)
}

export const twilioAccount = () => env('TWILIO_ACCOUNT_SID')
export const twilioToken = () => env('TWILIO_AUTH_TOKEN')

export type TwilioAnswer = {
  ok: boolean
  /** Twilio understood and said no, so nothing happened. Otherwise we can't tell. */
  refused: boolean
  sid: string | null
  status: string | null
  errorCode: number | null
}

const NO_ANSWER: TwilioAnswer = { ok: false, refused: false, sid: null, status: null, errorCode: null }

type Keys = NonNullable<ReturnType<typeof keys>>
const accountUrl = (key: Keys, path: string) => `https://api.twilio.com/2010-04-01/Accounts/${key.account}/${path}`
const authorization = (key: Keys) => `Basic ${Buffer.from(`${key.account}:${key.token}`).toString('base64')}`

async function request(path: string, form?: Record<string, string>): Promise<TwilioAnswer> {
  const key = keys()
  if (!key) return NO_ANSWER
  let res: Response
  try {
    res = await fetch(accountUrl(key, path), {
      method: form ? 'POST' : 'GET',
      headers: { Authorization: authorization(key) },
      body: form && new URLSearchParams(form),
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    return NO_ANSWER
  }
  const refused = res.status >= 400 && res.status < 500
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
  const code = refused ? body?.code : body?.error_code
  return {
    ok: res.ok && body !== null,
    refused,
    sid: typeof body?.sid === 'string' ? body.sid : null,
    status: refused || typeof body?.status !== 'string' ? null : body.status,
    errorCode: typeof code === 'number' ? code : null,
  }
}

/** Hands a text to Twilio, to send now or at `sendAt`. */
export function createText({ id, to, body, sendAt }: { /** Left out for an alert to a leader, which isn't in a conversation. */ id?: number; to: string; body: string; sendAt: Date | null }) {
  const site = appUrl()
  return request('Messages.json', {
    To: to,
    Body: body,
    MessagingServiceSid: keys()?.service ?? '',
    // Our own id comes back with each update, in case one arrives before we've saved Twilio's.
    // Twilio refuses an address it can't reach, like localhost.
    ...(id !== undefined && site?.startsWith('https://') ? { StatusCallback: statusUrl(id)! } : {}),
    ...(sendAt ? { ScheduleType: 'fixed', SendAt: sendAt.toISOString().replace(/\.\d+Z$/, 'Z') } : {}),
  })
}

export const statusUrl = (id?: number) => {
  const site = appUrl()
  return site && `${site}/api/twilio/status${id === undefined ? '' : `?text=${id}`}`
}
export const inboundUrl = () => {
  const site = appUrl()
  return site && `${site}/api/twilio/inbound`
}

export const cancelText = (sid: string) => request(`Messages/${encodeURIComponent(sid)}.json`, { Status: 'canceled' })
export const readText = (sid: string) => request(`Messages/${encodeURIComponent(sid)}.json`)

/** What browsers can show. Anything else, like a web page or an SVG, is never passed on, because it could run code here. */
const SHOWN: Record<string, 'image' | 'video'> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/webm': 'video',
  'video/3gpp': 'video',
}
const plainType = (type: unknown) => (typeof type === 'string' ? type.split(';')[0].trim().toLowerCase() : '')

/** Asks Twilio about a text's files. Null if it can't be reached or says no. Only the wait for an answer has a limit, not the download. */
async function askForMedia(path: string, headers: Record<string, string> = {}) {
  const key = keys()
  if (!key) return null
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), 8000)
  try {
    // Twilio sends us on to where the file is. fetch() leaves our keys behind when it goes to another site.
    const res = await fetch(accountUrl(key, path), {
      headers: { ...headers, Authorization: authorization(key) },
      signal: stop.signal,
    })
    if (res.ok) return res
    await res.body?.cancel()
    return null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** The pictures and videos that came with a text. Null if Twilio can't say. */
export async function listMedia(sid: string): Promise<TextMedia[] | null> {
  const res = await askForMedia(`Messages/${encodeURIComponent(sid)}/Media.json`)
  const body = (await res?.json().catch(() => null)) as { media_list?: { sid?: unknown; content_type?: unknown }[] } | null | undefined
  if (!Array.isArray(body?.media_list)) return null
  return body.media_list.flatMap(({ sid: file, content_type }) =>
    typeof file === 'string' ? [{ file, kind: SHOWN[plainType(content_type)] ?? 'other' }] : [],
  )
}

/** One of them, passed along as it arrives. `range` is the part of a video the browser wants: iPhones won't play one without it. */
export async function readMedia(sid: string, file: string, range?: string) {
  const res = await askForMedia(`Messages/${encodeURIComponent(sid)}/Media/${encodeURIComponent(file)}`, range ? { Range: range } : {})
  if (!res) return null
  const type = plainType(res.headers.get('Content-Type'))
  if (!(type in SHOWN)) {
    await res.body?.cancel()
    return null
  }
  const headers = new Headers({
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=3600',
  })
  // fetch() unpacks a compressed answer, and then the length it came with is wrong.
  const passOn = res.headers.has('Content-Encoding') ? [] : ['Content-Length', 'Content-Range', 'Accept-Ranges']
  for (const name of passOn) {
    const value = res.headers.get(name)
    if (value) headers.set(name, value)
  }
  return new Response(res.body, { status: res.status === 206 ? 206 : 200, headers })
}
