import { createHmac, timingSafeEqual } from 'node:crypto'
import { OPTED_OUT, type TextStatus } from '../shared/texting.ts'
import type { TextMedia } from '../shared/contract.ts'

/** Talks to Bird, which carries our texts. Docs: https://bird.com/docs/guides/sms/sending-sms */

const env = (name: string) => process.env[name]?.trim() || null

/** Null unless everything is set. Without the webhook's secret we'd never hear someone say STOP. */
export function birdKeys() {
  const key = env('BIRD_API_KEY')
  // The key says which of Bird's regions it works in, and the others refuse it.
  const region = /^bk_(us1|eu1)_/.exec(key ?? '')?.[1]
  return key && region && env('BIRD_WEBHOOK_SECRET') && env('APP_URL') ? { key, url: `https://${region}.platform.bird.com/v1` } : null
}

// Sending

export type Sent =
  | { answer: 'accepted'; id: string | null }
  /** It wasn't sent, and trying again later may work. */
  | { answer: 'later'; seconds: number }
  /** It wasn't sent, and won't be. */
  | { answer: 'refused'; error: string }
  /** It may have gone out. */
  | { answer: 'unknown' }

/** Bird's codes for a text it won't take, as the words its updates use. Anything else keeps its code. */
const REFUSALS: Record<string, string> = {
  E12077: OPTED_OUT,
  E25000: OPTED_OUT,
  E12087: 'invalid_destination',
  E12014: 'sender_unregistered',
  E12015: 'sender_unregistered',
}
const TRY_LATER = 'E01033'
const STILL_WORKING = 'E01004'

async function ask(url: string, init: RequestInit): Promise<Sent> {
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) })
  } catch {
    return { answer: 'unknown' }
  }
  const body = (await res.json().catch(() => null)) as { id?: unknown; error?: { code?: unknown } } | null
  if (res.ok) return { answer: 'accepted', id: typeof body?.id === 'string' ? body.id : null }
  const code = typeof body?.error?.code === 'string' && /^E\d{5}$/.test(body.error.code) ? body.error.code : null
  if (res.status === 429 || code === TRY_LATER) {
    const seconds = Number(res.headers.get('Retry-After'))
    return { answer: 'later', seconds: seconds > 0 ? Math.min(seconds, 3600) : 60 }
  }
  if (res.status >= 500 || code === STILL_WORKING) return { answer: 'unknown' }
  if (res.status === 402) return { answer: 'refused', error: 'insufficient_balance' }
  return { answer: 'refused', error: (code && REFUSALS[code]) || code || `HTTP ${res.status}` }
}

/** If the first answer is unclear, asks once more with the same key and words. Bird sends those once, and says what it did. */
export async function sendWithBird({ from, to, body, key, about }: { from: string; to: string; body: string; key: string; about?: string }): Promise<Sent> {
  const keys = birdKeys()
  if (!keys) return { answer: 'refused', error: 'stopped' }
  const init = {
    method: 'POST',
    headers: { Authorization: `Bearer ${keys.key}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ from, to, text: body, category: 'transactional', ...(about ? { metadata: { text: about } } : {}) }),
  }
  const first = await ask(`${keys.url}/sms/messages`, init)
  if (first.answer !== 'unknown') return first
  const second = await ask(`${keys.url}/sms/messages`, init)
  // Only a yes settles it. "Not now" and "no" are about the second request, and the first may still have gone.
  return second.answer === 'accepted' ? second : { answer: 'unknown' }
}

// Hearing back

/** How old a webhook can be, so nobody can save one and send it again. */
const MAX_AGE_SECONDS = 5 * 60

/** Whether Bird signed this. It uses https://www.standardwebhooks.com. `body` must be exactly what arrived. */
export function signedByBird(header: (name: string) => string | undefined, body: string, now = Date.now()) {
  const secret = env('BIRD_WEBHOOK_SECRET')
  const [id, at, signatures] = [header('webhook-id'), header('webhook-timestamp'), header('webhook-signature')]
  if (!secret || !id || !at || !signatures || !/^\d+$/.test(at)) return false
  if (Math.abs(now / 1000 - Number(at)) > MAX_AGE_SECONDS) return false
  const wanted = createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${at}.${body}`).digest()
  // There can be several while a secret is being changed.
  return signatures.split(' ').some((signature) => {
    const [version, value = ''] = signature.split(',')
    const sent = Buffer.from(value, 'base64')
    return version === 'v1' && sent.length === wanted.length && timingSafeEqual(sent, wanted)
  })
}

/** What each update means for a text we sent. */
export const STATUS_EVENTS: Record<string, TextStatus> = {
  'sms.accepted': 'queued',
  'sms.sent': 'sent',
  'sms.delivered': 'delivered',
  'sms.undelivered': 'failed',
  'sms.failed': 'failed',
  'sms.rejected': 'failed',
  'sms.expired': 'failed',
}

// Pictures and videos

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
const plainType = (type: string | null) => (type ?? '').split(';')[0].trim().toLowerCase()

export const kindOf = (type: string): TextMedia['kind'] => SHOWN[plainType(type)] ?? 'other'

/** One file that came with a text, passed along as it arrives. `range` is the part of a video the browser wants: iPhones won't play one without it. */
export async function readMedia(textId: string, file: string, range?: string) {
  const keys = birdKeys()
  if (!keys) return null
  const stop = new AbortController()
  // Only the wait for an answer has a limit, not the download.
  const timer = setTimeout(() => stop.abort(), 8000)
  try {
    const found = await fetch(`${keys.url}/sms/messages/${encodeURIComponent(textId)}/media/${encodeURIComponent(file)}`, {
      headers: { Authorization: `Bearer ${keys.key}` },
      redirect: 'manual',
      signal: stop.signal,
    })
    await found.body?.cancel()
    // Bird sends us on to where the file is. Our key stays behind.
    const place = found.headers.get('Location')
    if (found.status < 300 || found.status > 399 || !place?.startsWith('https://')) return null
    const res = await fetch(place, { headers: range ? { Range: range } : {}, signal: stop.signal })
    const type = plainType(res.headers.get('Content-Type'))
    if (!res.ok || !(type in SHOWN)) {
      await res.body?.cancel()
      return null
    }
    const headers = new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' })
    // fetch() unpacks a compressed answer, and then the length it came with is wrong.
    const passOn = res.headers.has('Content-Encoding') ? [] : ['Content-Length', 'Content-Range', 'Accept-Ranges']
    for (const name of passOn) {
      const value = res.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(res.body, { status: res.status === 206 ? 206 : 200, headers })
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
