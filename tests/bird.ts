import { createHmac, randomUUID } from 'node:crypto'
import { expect, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { textNumbers } from '../server/schema.ts'
import { NUMBER_GROUPS, type NumberGroup } from '../shared/texting.ts'

/** Stands in for Bird, and follows its docs: what it accepts, one answer per key, and how it signs webhooks. */

export const SITE = 'https://ward.example'
export const NUMBERS: Record<NumberGroup, string> = {
  executive_secretary: '+18015559001',
  elders_quorum: '+18015559002',
  relief_society: '+18015559003',
  ward: '+18015559004',
}
const KEY = 'bk_us1_test'
const SECRET = `whsec_${Buffer.from('a secret for tests').toString('base64')}`

type Sent = { id: string; from: string; to: string; text: string; category: string; metadata?: { text: string }; key: string }
type Answer = () => Response | Promise<Response>

export const bird = {
  sent: [] as Sent[],
  /** Answers the next requests to send a text, instead of accepting them. */
  next: [] as Answer[],
  /** Files it keeps, by id: their type and contents. */
  files: {} as Record<string, [string, string]>,
  asked: [] as { url: string; headers: Record<string, string> }[],
  to: (mobile: string) => bird.sent.filter((s) => s.to === mobile),
}
let answered = new Map<string, { body: string; id: string }>()

export const refuse = (status: number, code: string, headers: Record<string, string> = {}): Answer => () =>
  Response.json({ error: { type: 'x', code, name: 'X', message: 'x', request_id: 'x' } }, { status, headers })
export const offline: Answer = () => Promise.reject(new Error('offline'))
/** The text is sent, and the answer is lost. */
export const lost: Answer = () => Promise.reject(new Error('sent, but no answer'))

const FIELDS = ['from', 'to', 'text', 'category', 'metadata', 'reference', 'tags', 'validity_period', 'options']

async function fakeFetch(url: string, init: RequestInit = {}) {
  const headers = (init.headers ?? {}) as Record<string, string>
  bird.asked.push({ url, headers })
  if (url.startsWith('https://storage.example/')) {
    // The file's own address is already signed, and our key must never go there.
    expect(headers.Authorization).toBeUndefined()
    const [type, body] = bird.files[url.split('/').at(-1)!]
    const part = headers.Range ? { status: 206, headers: { 'Content-Type': type, 'Content-Range': 'bytes 0-1/3' } } : { headers: { 'Content-Type': type } }
    return new Response(body, part)
  }
  if (!url.startsWith('https://us1.platform.bird.com/v1/sms/messages')) throw new Error(`Unexpected request to ${url}`)
  if (headers.Authorization !== `Bearer ${KEY}`) return refuse(401, 'E01001')()
  if (init.method !== 'POST') {
    const file = url.split('/media/')[1]
    if (!(file in bird.files)) return refuse(404, 'E01002')()
    return new Response(null, { status: 302, headers: { Location: `https://storage.example/${file}` } })
  }
  const raw = String(init.body)
  const key = headers['Idempotency-Key']
  const body = JSON.parse(raw) as Omit<Sent, 'id' | 'key'>
  const accept = () => {
    const before = answered.get(key)
    if (before) return before.body === raw ? Response.json({ id: before.id, status: 'accepted' }, { status: 202 }) : refuse(409, 'E01005')()
    const id = `sms_${bird.sent.length + 1}`
    answered.set(key, { body: raw, id })
    bird.sent.push({ ...body, id, key })
    return Response.json({ id, status: 'accepted' }, { status: 202 })
  }
  if (!key || Object.keys(body).some((field) => !FIELDS.includes(field)) || !/^\+1\d{10}$/.test(body.to) || !body.text) return refuse(422, 'E12099')()
  if (!Object.values(NUMBERS).includes(body.from)) return refuse(422, 'E12056')()
  const special = bird.next.shift()
  if (!special) return accept()
  if (special === lost) accept()
  return special()
}

/** Turns texting on, with all four numbers. Call it after resetDatabase(). */
export async function startBird(env: Record<string, string> = {}) {
  Object.assign(bird, { sent: [], next: [], files: {}, asked: [] })
  answered = new Map()
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
  const settings = {
    VERCEL_ENV: 'production',
    APP_URL: SITE,
    BIRD_API_KEY: KEY,
    BIRD_WEBHOOK_SECRET: SECRET,
    LIVE_SMS_ENABLED: 'on',
    CRON_SECRET: 'a-long-enough-secret',
    ...env,
  }
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value)
  await db.insert(textNumbers).values(NUMBER_GROUPS.map((group) => ({ group, number: NUMBERS[group] })))
}

type Hook = { eventId?: string; at?: Date; signedAt?: Date; secret?: string; signature?: string; sentBody?: string }

/** A webhook, signed the way Bird signs them. */
export function hook(type: string, data: object, { eventId = randomUUID(), at = new Date(), signedAt = new Date(), secret = SECRET, signature, sentBody }: Hook = {}) {
  const body = JSON.stringify({ type, timestamp: at.toISOString(), data })
  const seconds = String(Math.floor(signedAt.getTime() / 1000))
  const mac = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${eventId}.${seconds}.${body}`).digest('base64')
  return app.request('/api/bird/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'webhook-id': eventId, 'webhook-timestamp': seconds, 'webhook-signature': signature ?? `v1,bm90IHRoaXM= v1,${mac}` },
    body: sentBody ?? body,
  })
}

let incoming = 0
/** Someone texts one of our numbers. */
export async function textIn(from: string, text: string, { to = 'executive_secretary', id = `sms_in${++incoming}`, media, ...options }: Hook & { to?: NumberGroup; id?: string; media?: object[] } = {}) {
  const res = await hook('sms.received', { sms_id: id, content_type: media ? 'mms' : 'sms', from, to: NUMBERS[to], ...(text ? { text } : {}), ...(media ? { media } : {}) }, options)
  expect(res.status).toBe(204)
}

/** Bird says what happened to a text it took. */
export const update = (type: string, sent: Pick<Sent, 'id' | 'metadata'>, error?: string, options?: Hook) =>
  hook(`sms.${type}`, { sms_id: sent.id, metadata: sent.metadata, ...(error ? { error: { code: error, permanent: true } } : {}) }, options)
