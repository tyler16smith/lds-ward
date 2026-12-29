import { timingSafeEqual } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { Context, Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { asksToStop, keywordIn, readerOf, settingsText, stoppedText, strangerText, type NumberGroup } from '../../shared/texting.ts'
import { alertLeader, answeredAlert, type Reply } from '../alerts.ts'
import { signedByBird, STATUS_EVENTS } from '../bird.ts'
import { dailyJob } from '../daily.ts'
import { db, rowsOf } from '../db.ts'
import { badRequest, forbidden, unauthorized, unavailable } from '../http.ts'
import { appUrl } from '../host.ts'
import { limit, type Limit } from '../rate-limit.ts'
import { sendRepeats } from '../repeats.ts'
import { rawRoute } from '../route.ts'
import { doneHolding, routeText, type Held } from '../routing.ts'
import { textMessages } from '../schema.ts'
import { wardsOf } from '../signups.ts'
import { isReal, ourNumber, sendSms } from '../sms.ts'
import { isOptedOut, memberWith, moveForward, setOptOut, textNamed } from '../texting.ts'
import { wardById, wardUrl, type Ward } from '../ward.ts'

/** Refuses anything Bird didn't sign. Hono keeps the body, so the check and the handler can both read it. */
async function fromBird(c: Context) {
  if (!process.env.BIRD_WEBHOOK_SECRET?.trim()) throw unavailable('Texting isn’t set up.')
  if (!signedByBird((name) => c.req.header(name), await c.req.text())) throw forbidden('This didn’t come from Bird.')
}

function fromVercel(c: Context) {
  const secret = process.env.CRON_SECRET?.trim()
  const sent = Buffer.from(c.req.header('Authorization') ?? '')
  const wanted = Buffer.from(`Bearer ${secret}`)
  if (!secret || secret.length < 16 || sent.length !== wanted.length || !timingSafeEqual(sent, wanted)) {
    throw unauthorized('This runs on its own.')
  }
}

// Postgres can't store this character, and nobody types it.
const clean = (text: string) => text.replaceAll('\0', '')

const words = (value: unknown, most: number) => (typeof value === 'string' ? clean(value).slice(0, most) : '')

/** Bird sends an update again if it isn't sure we got it. Whether this is the first time. */
async function isFirst(eventId: string) {
  try {
    await limit('bird-event', eventId, { max: 1, minutes: 3 * 24 * 60 })
    return true
  } catch (err) {
    if (err instanceof HTTPException) return false
    throw err
  }
}

type Data = Record<string, unknown>

/** The pictures and videos that came with a text. One without an id wasn't kept, so it only counts. */
function filesIn(media: unknown) {
  const all = (Array.isArray(media) ? (media as Data[]) : []).slice(0, 20)
  return {
    pictures: all.length,
    media: all.flatMap(({ id, mime_type }) =>
      typeof id === 'string' && /^smf_\w{1,60}$/.test(id) ? [{ id, type: words(mime_type, 100) }] : [],
    ),
  }
}

/** Saves a text to one of our numbers. The number says which group it's for. Null if we already have it. */
async function saveReply(ward: Ward, group: NumberGroup, mobile: string, text: Held) {
  const saved = await db.execute(sql`
    WITH thread AS (
      INSERT INTO text_threads (ward_id, number_group, mobile, member_id) VALUES (${ward.id}, ${group}, ${mobile}, ${memberWith(ward, mobile)})
      ON CONFLICT (ward_id, number_group, mobile) DO UPDATE SET member_id = COALESCE(text_threads.member_id, excluded.member_id)
      RETURNING id, ward_id, assigned_to
    ), last AS (
      SELECT t.id FROM text_messages t JOIN thread ON t.thread_id = thread.id
      WHERE t.direction = 'out' AND t.status NOT IN ('failed', 'waiting', 'cancelled')
      ORDER BY COALESCE(t.send_at, t.created_at) DESC, t.id DESC LIMIT 1
    )
    INSERT INTO text_messages (ward_id, thread_id, direction, body, pictures, media, kind, provider_id, status, number_group, organization, created_at)
    SELECT ward_id, id, 'in', ${text.body}::text, ${text.pictures}::int, ${JSON.stringify(text.media)}::text::jsonb, 'person', ${text.providerId}::text, 'received',
      ${group}::text, ${readerOf(group)}::text, ${text.at.toISOString()}::timestamptz
    FROM thread
    ON CONFLICT (provider_id) DO NOTHING
    RETURNING id, thread_id AS "threadId", organization, (SELECT id FROM last) AS answering, (SELECT assigned_to FROM thread) AS "assignedTo"
  `)
  return rowsOf<Reply>(saved)[0] ?? null
}

const under = async (action: string, who: string, cap: Limit) => {
  try {
    await limit(action, who, cap)
    return true
  } catch (err) {
    if (err instanceof HTTPException) return false
    throw err
  }
}

// Each answer costs money, and two phones that answer automatically could go back and forth.
const STRANGER_LIMIT: Limit = { max: 1, minutes: 30 * 24 * 60 }
const ANSWER_LIMIT: Limit = { max: 5, minutes: 24 * 60 }

/** Someone texted one of our numbers. */
async function received(eventId: string, data: Data, at: Date) {
  const [providerId, mobile, to] = [words(data.sms_id, 100), words(data.from, 40), words(data.to, 40)]
  if (!providerId || !mobile) throw badRequest('Something is missing.')
  const number = await ourNumber(to)
  if (!number) return console.error('A text came to a number that isn’t in text_numbers.')
  const body = words(data.text, 5000)
  const { group } = number
  const own = number.wardId ? await wardById(number.wardId) : null
  const text: Held = { providerId, body, at, ...filesIn(data.media) }
  /** Answers with a text of our own, once for each text they send. */
  const say = async (answer: string, action: string, cap: Limit) => {
    if (!isReal(mobile) || (await isOptedOut(group, mobile))) return
    if (!(await isFirst(eventId)) || !(await under(action, `${group} ${mobile}`, cap))) return
    await sendSms({ ward: own, group, to: mobile, body: answer, key: eventId })
  }

  // First, because STOP counts whatever happens to the rest. Bird answers STOP, START and HELP itself.
  const keyword = keywordIn(body)
  if (keyword === 'STOP' || keyword === 'START') await setOptOut(group, mobile, keyword === 'STOP', at)
  if (keyword === 'SETTINGS') {
    const [only, another] = own ? [own] : await wardsOf(mobile)
    return say(settingsText(only && !another ? wardUrl(only, '/texts') : `${appUrl()}/texts`), 'settings', ANSWER_LIMIT)
  }
  // In their own words. Bird doesn't know about this one, so we say it worked.
  const asked = !keyword && text.pictures === 0 && asksToStop(body)
  if (asked) {
    await say(stoppedText(group), 'stopped', ANSWER_LIMIT)
    await setOptOut(group, mobile, true, at)
  }
  if (keyword || asked) {
    // It shows in the conversation, if there's only one it could be in.
    const [only, another] = own ? [own] : await wardsOf(mobile)
    if (only && !another) await saveReply(only, group, mobile, text)
    return
  }

  // A leader answering an alert, as if it came from the member. It isn't theirs to the ward, so it isn't saved.
  const alert = await answeredAlert(group, mobile, text.pictures > 0 ? null : body)
  if (alert) {
    if (alert.say && (await isFirst(eventId))) await sendSms({ ward: own, group, to: mobile, body: alert.say, key: eventId })
    return
  }
  const route = own ? { to: own } : await routeText(group, mobile, text)
  if (!route.to) {
    if ('ask' in route) return say(route.ask, 'which-ward', ANSWER_LIMIT)
    return say(strangerText(`${appUrl()}/texts`), 'stranger', STRANGER_LIMIT)
  }
  const answered = 'held' in route
  for (const one of answered ? route.held : [text]) {
    const reply = await saveReply(route.to, group, mobile, one)
    if (reply) await alertLeader(route.to, mobile, { ...reply, body: one.body, pictures: one.pictures })
  }
  if (answered) {
    await doneHolding(route.held)
    await say(route.say, 'which-ward', ANSWER_LIMIT)
  }
}

/** What happened to a text we sent. */
async function updated(type: string, data: Data, at: Date) {
  const providerId = words(data.sms_id, 100)
  if (!providerId) throw badRequest('Something is missing.')
  // Our own name for it, in case this arrives before we've saved Bird's id.
  const id = textNamed((data.metadata as Data | null | undefined)?.text)
  const which =
    id === null
      ? eq(textMessages.providerId, providerId)
      : sql`${textMessages.id} = ${id} AND COALESCE(${textMessages.providerId}, ${providerId}::text) = ${providerId}::text`
  const status = STATUS_EVENTS[type]
  const error = status === 'failed' ? words((data.error as Data | null | undefined)?.code, 60) || type : null
  await moveForward(and(eq(textMessages.direction, 'out'), which), { status, providerId, error }, at)
}

export function registerServiceRoutes(app: Hono) {
  // Everything Bird tells us: texts from people, what happened to ours, and who opted out.
  rawRoute(app, 'POST /api/bird/webhook', 'Bird’s signature', fromBird, async (c) => {
    const event = (await c.req.json().catch(() => null)) as { type?: unknown; timestamp?: unknown; data?: Data } | null
    const type = event?.type
    if (typeof type !== 'string') throw badRequest('Something is missing.')
    const data = event?.data ?? {}
    const time = new Date(typeof event?.timestamp === 'string' ? event.timestamp : '')
    // Never later than now, or a wrong clock could make a STOP outlast the START after it.
    const at = Number.isNaN(time.getTime()) || time > new Date() ? new Date() : time
    if (type === 'sms.received') await received(c.req.header('webhook-id')!, data, at)
    else if (type in STATUS_EVENTS) await updated(type, data, at)
    else if (type === 'sms_suppression.created') {
      const number = await ourNumber(words(data.originator, 40))
      const mobile = words(data.destination, 40)
      if (number && mobile) await setOptOut(number.group, mobile, true, at)
    }
    // Anything else is new to us, and Bird would keep sending it if we said no.
    return c.body(null, 204)
  })

  rawRoute(app, 'GET /api/cron/daily', 'CRON_SECRET', fromVercel, async (c) => {
    const { failed, ...done } = await dailyJob()
    return c.json({ ...done, failed }, failed.length > 0 ? 500 : 200)
  })

  // Later in the day than the other job, because lists only go out between 9 AM and 8 PM.
  rawRoute(app, 'GET /api/cron/lists', 'CRON_SECRET', fromVercel, async (c) => {
    const done = await sendRepeats()
    return c.json(done, done.failed + done.unfinished > 0 ? 500 : 200)
  })
}
