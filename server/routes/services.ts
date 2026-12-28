import { timingSafeEqual } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { Context, Hono } from 'hono'
import { validateRequest } from 'twilio/lib/webhooks/webhooks.js'
import { fromTwilioStatus, optOutIn } from '../../shared/texting.ts'
import { alertLeader, answeredAlert, type Reply } from '../alerts.ts'
import { dailyJob } from '../daily.ts'
import { db, rowsOf } from '../db.ts'
import { badRequest, forbidden, unauthorized, unavailable } from '../http.ts'
import { sendRepeats } from '../repeats.ts'
import { rawRoute } from '../route.ts'
import { textMessages } from '../schema.ts'
import { memberWith, moveForward, optBackIn, optOut } from '../texting.ts'
import { inboundUrl, statusUrl, twilioAccount, twilioToken } from '../twilio.ts'
import { textingWard } from '../ward.ts'

/** What Twilio sent. Hono keeps the parsed form, so the check and the handler can both read it. */
async function fields(c: Context) {
  const form = await c.req.parseBody()
  return Object.fromEntries(Object.entries(form).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
}

const ourTextId = (c: Context) => {
  const value = c.req.query('text')
  return value && /^\d{1,9}$/.test(value) ? Number(value) : undefined
}

/** Refuses anything Twilio didn't sign for this exact address. The address comes from APP_URL, never from the request. */
async function fromTwilio(c: Context, url: string | null) {
  const token = twilioToken()
  if (!token || !url || !process.env.APP_URL) throw unavailable('Texting isn’t set up.')
  const params = await fields(c)
  const signature = c.req.header('X-Twilio-Signature') ?? ''
  if (!validateRequest(token, signature, url, params) || params.AccountSid !== twilioAccount()) {
    throw forbidden('This didn’t come from Twilio.')
  }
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

/** How long after two groups text someone we can't tell which one they're answering. */
const UNCLEAR_DAYS = 3

/** Our answer to Twilio, with a text to send back if there is one. */
const twiml = (c: Context, say: string | null = null) => {
  const safe = say?.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const body = `<?xml version="1.0" encoding="UTF-8"?><Response>${safe ? `<Message>${safe}</Message>` : ''}</Response>`
  return c.body(body, 200, { 'Content-Type': 'text/xml' })
}

export function registerServiceRoutes(app: Hono) {
  // Someone texted the ward. Our one number belongs to one ward, so that's who every text is for.
  rawRoute(
    app,
    'POST /api/twilio/inbound',
    'Twilio’s signature',
    (c) => fromTwilio(c, inboundUrl()),
    async (c) => {
      const { From, Body = '', MessageSid, NumMedia, OptOutType } = await fields(c)
      if (!From || !MessageSid) throw badRequest('Something is missing.')
      const ward = await textingWard()
      if (!ward) throw unavailable('No ward has texting.')
      const mobile = clean(From).slice(0, 40)
      const body = clean(Body).slice(0, 5000)
      const pictures = Math.min(Number.parseInt(NumMedia ?? '0', 10) || 0, 20)
      const asked = optOutIn(body, OptOutType)
      // A leader answering an alert, as if it came from the member. It isn't theirs to the ward, so it isn't saved.
      if (!asked && OptOutType !== 'HELP') {
        const alert = await answeredAlert(ward, mobile, pictures > 0 ? null : body)
        if (alert) return twiml(c, alert.say)
      }
      // The ward has one number, so a reply is taken to answer whoever texted them last: a presidency, or the bishopric.
      // If more than one of them did in the last few days, we can't tell, so only the bishopric sees it.
      // Twilio may send the same text twice. Its id keeps the second one out.
      const saved = await db.execute(sql`
        WITH thread AS (
          INSERT INTO text_threads (ward_id, mobile, member_id) VALUES (${ward.id}, ${mobile}, ${memberWith(ward, mobile)})
          ON CONFLICT (ward_id, mobile) DO UPDATE SET member_id = COALESCE(text_threads.member_id, excluded.member_id)
          RETURNING id, ward_id
        ), said AS (
          SELECT t.id, t.organization, COALESCE(t.send_at, t.created_at) AS at
          FROM text_messages t JOIN thread ON t.thread_id = thread.id
          WHERE t.direction = 'out' AND t.status NOT IN ('failed', 'cancelling', 'cancelled')
            AND (t.send_at IS NULL OR t.send_at <= now())
        ), last AS (
          SELECT * FROM said ORDER BY at DESC, id DESC LIMIT 1
        ), others AS (
          SELECT EXISTS (
            SELECT 1 FROM said, last
            WHERE said.organization IS DISTINCT FROM last.organization AND said.at > now() - make_interval(days => ${UNCLEAR_DAYS}::int)
          ) AS unclear
        )
        INSERT INTO text_messages (ward_id, thread_id, direction, body, pictures, kind, twilio_sid, status, organization)
        SELECT ward_id, id, 'in', ${body}::text, ${pictures}::int, 'person', ${MessageSid}::text, 'received',
          CASE WHEN others.unclear THEN NULL ELSE (SELECT organization FROM last) END
        FROM thread, others
        ON CONFLICT (twilio_sid) DO NOTHING
        RETURNING id, thread_id AS "threadId", organization, (SELECT id FROM last) AS answering, (SELECT unclear FROM others) AS unclear
      `)
      if (asked === 'STOP') await optOut(ward, mobile)
      if (asked === 'START') await optBackIn(ward, mobile)
      // An empty answer, because a person replies. Twilio itself answers STOP, START and HELP.
      const [reply] = rowsOf<Reply>(saved)
      if (reply && !asked && OptOutType !== 'HELP') await alertLeader(ward, mobile, { ...reply, body, pictures })
      return twiml(c)
    },
  )

  // What happened to a text we sent.
  rawRoute(
    app,
    'POST /api/twilio/status',
    'Twilio’s signature',
    (c) => fromTwilio(c, statusUrl(ourTextId(c))),
    async (c) => {
      const { MessageSid, MessageStatus = '', ErrorCode } = await fields(c)
      if (!MessageSid) throw badRequest('Something is missing.')
      const id = ourTextId(c)
      const code = Number.parseInt(ErrorCode ?? '', 10)
      await moveForward(
        and(
          eq(textMessages.direction, 'out'),
          id === undefined
            ? eq(textMessages.twilioSid, MessageSid)
            : sql`${textMessages.id} = ${id} AND COALESCE(${textMessages.twilioSid}, ${MessageSid}::text) = ${MessageSid}::text`,
        ),
        { status: fromTwilioStatus(MessageStatus), sid: MessageSid, errorCode: Number.isNaN(code) ? null : code },
      )
      return c.body(null, 204)
    },
  )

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
