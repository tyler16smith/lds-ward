import { toMobile, type TextingMode } from '../shared/texting.ts'


const env = (name: string) => process.env[name]?.trim() || null
const isProduction = () => process.env.VERCEL_ENV === 'production'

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

async function request(path: string, form?: Record<string, string>): Promise<TwilioAnswer> {
  const key = keys()
  if (!key) return NO_ANSWER
  let res: Response
  try {
    res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${key.account}/${path}`, {
      method: form ? 'POST' : 'GET',
      headers: { Authorization: `Basic ${Buffer.from(`${key.account}:${key.token}`).toString('base64')}` },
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
export function createText({ id, to, body, sendAt }: { id: number; to: string; body: string; sendAt: Date | null }) {
  const site = appUrl()
  return request('Messages.json', {
    To: to,
    Body: body,
    MessagingServiceSid: keys()?.service ?? '',
    // Our own id comes back with each update, in case one arrives before we've saved Twilio's.
    // Twilio refuses an address it can't reach, like localhost.
    ...(site?.startsWith('https://') ? { StatusCallback: statusUrl(id)! } : {}),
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
