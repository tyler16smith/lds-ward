import { timingSafeEqual } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { Context, Hono } from 'hono'
import { validateRequest } from 'twilio/lib/webhooks/webhooks.js'
import { fromTwilioStatus, optOutIn } from '../../shared/texting.ts'
import { dailyJob } from '../daily.ts'
import { db } from '../db.ts'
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
      // The ward has one number, so a reply is taken to answer whoever texted them last: a presidency, or the bishopric.
      // Twilio may send the same text twice. Its id keeps the second one out.
      await db.execute(sql`
        WITH thread AS (
          INSERT INTO text_threads (ward_id, mobile, member_id) VALUES (${ward.id}, ${mobile}, ${memberWith(ward, mobile)})
          ON CONFLICT (ward_id, mobile) DO UPDATE SET member_id = COALESCE(text_threads.member_id, excluded.member_id)
          RETURNING id, ward_id
        )
        INSERT INTO text_messages (ward_id, thread_id, direction, body, pictures, kind, twilio_sid, status, organization)
        SELECT ward_id, id, 'in', ${body}::text, ${pictures}::int, 'person', ${MessageSid}::text, 'received', (
          SELECT last.organization FROM text_messages last
          WHERE last.thread_id = thread.id AND last.direction = 'out'
            AND last.status NOT IN ('failed', 'cancelling', 'cancelled')
            AND (last.send_at IS NULL OR last.send_at <= now())
          ORDER BY COALESCE(last.send_at, last.created_at) DESC, last.id DESC LIMIT 1
        ) FROM thread
        ON CONFLICT (twilio_sid) DO NOTHING
      `)
      const asked = optOutIn(body, OptOutType)
      if (asked === 'STOP') await optOut(ward, mobile)
      if (asked === 'START') await optBackIn(ward, mobile)
      // An empty answer, because a person replies. Twilio itself answers STOP, START and HELP.
      return c.body('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', 200, { 'Content-Type': 'text/xml' })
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
