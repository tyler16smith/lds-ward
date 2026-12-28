import { and, desc, eq, isNotNull, isNull, lte, max, ne, notInArray, or, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import { alertsInput, linkInput, readInput, replyInput } from '../../shared/inputs.ts'
import { presidencyOf } from '../../shared/permissions.ts'
import { sameName } from '../../shared/outreach.ts'
import { NO_TEXT_REASONS, whyNoReply } from '../../shared/texting.ts'
import { callingsByMember } from '../callings.ts'
import { db } from '../db.ts'
import { conflict, notFound, only, unavailable } from '../http.ts'
import type { Presidency } from '../presidency.ts'
import { leaderRoute } from '../route.ts'
import { myAlerts, saveAlerts, settleAlerts, turnOffAlerts } from '../alerts.ts'
import { heGroupMembers, members, portalUsers, textMessages, textOptOuts, textReads, textThreads } from '../schema.ts'
import { sendText } from '../texting.ts'
import { listMedia, readMedia, textingMode, whyNotInTest } from '../twilio.ts'
import { inWard, type Ward } from '../ward.ts'

const ok = { ok: true } as const

/** When a text went, or will go. */
const at = sql<Date>`COALESCE(${textMessages.sendAt}, ${textMessages.createdAt})`.mapWith(textMessages.createdAt)

/** The newest messages a conversation shows. A year of texts with one person is nowhere near this. */
const MOST_MESSAGES = 500

// A cancelled reminder never reached them, so it isn't part of the conversation.
const wasKept = notInArray(textMessages.status, ['cancelling', 'cancelled'])

/** The texts a presidency can see: its own, and the replies to them. The rest of a conversation stays with the bishopric. */
const ownTexts = (presidency: Presidency) => (presidency ? eq(textMessages.organization, presidency) : undefined)

async function threadById(ward: Ward, id: number, presidency: Presidency) {
  const isOwn = sql`(${presidency}::text IS NULL OR m.organization = ${presidency}::text)`
  return only(
    await db
      .select({
        id: textThreads.id,
        mobile: textThreads.mobile,
        memberId: textThreads.memberId,
        name: members.name,
        // They agreed at the number on their record, which may not be this one any more.
        agreed: sql<boolean>`COALESCE(${members.textConsentAt} IS NOT NULL AND ${members.mobile} = ${textThreads.mobile}, false)`,
        optedOut: sql<boolean>`${textOptOuts.mobile} IS NOT NULL`,
        textedUs: sql<boolean>`EXISTS (
          SELECT 1 FROM text_messages m WHERE m.thread_id = ${textThreads.id} AND m.direction = 'in' AND ${isOwn}
        )`,
      })
      .from(textThreads)
      .leftJoin(members, eq(members.id, textThreads.memberId))
      .leftJoin(textOptOuts, and(eq(textOptOuts.wardId, textThreads.wardId), eq(textOptOuts.mobile, textThreads.mobile)))
      .where(
        inWard(
          textThreads,
          ward,
          eq(textThreads.id, id),
          presidency
            ? sql`EXISTS (
                SELECT 1 FROM text_messages m WHERE m.thread_id = ${textThreads.id} AND m.direction <> 'event' AND ${isOwn}
              )`
            : undefined,
        ),
      ),
    'That conversation no longer exists.',
  )
}

/** Twilio's id for a text someone can see, or null if nothing came with it. */
async function textWithMedia(ward: Ward, id: number, presidency: Presidency) {
  const text = only(
    await db
      .select({ sid: textMessages.twilioSid, pictures: textMessages.pictures })
      .from(textMessages)
      .where(inWard(textMessages, ward, eq(textMessages.id, id), wasKept, ownTexts(presidency))),
    'That text no longer exists.',
  )
  return text.pictures > 0 ? text.sid : null
}

/** A few details about who a number is linked to. */
async function memberDetails(ward: Ward, id: number | null) {
  if (id === null) return null
  const [everyone, callings, inGroups] = await Promise.all([
    db
      .select({
        id: members.id,
        name: members.name,
        phone: members.phone,
        mobile: members.mobile,
        email: members.email,
        organization: members.organization,
      })
      .from(members)
      .where(inWard(members, ward)),
    callingsByMember(ward),
    db
      .select({ name: heGroupMembers.name, apartment: heGroupMembers.apartment })
      .from(heGroupMembers)
      .where(inWard(heGroupMembers, ward, isNotNull(heGroupMembers.apartment)))
      .orderBy(desc(heGroupMembers.id)),
  ])
  const found = everyone.find((m) => m.id === id)
  if (!found) return null
  const { id: _id, name, ...details } = found
  // Groups hold typed names. When two members share one, we can't tell whose apartment it is.
  const onlyOne = everyone.filter((m) => sameName(m.name, name)).length === 1
  const apartment = (onlyOne && inGroups.find((g) => sameName(g.name, name))?.apartment) || null
  return { ...details, apartment, callings: callings.get(id) ?? [] }
}

/** Remembers how far someone read. Never goes back, if two tabs finish out of order. */
const markRead = (rows: { userId: number; threadId: number; lastMessageId: number }[]) =>
  db
    .insert(textReads)
    .values(rows)
    .onConflictDoUpdate({
      target: [textReads.userId, textReads.threadId],
      set: { lastMessageId: sql`GREATEST(${textReads.lastMessageId}, excluded.last_message_id)` },
    })

const newestIn = (ward: Ward, presidency: Presidency) =>
  db
    .select({ threadId: textMessages.threadId, id: max(textMessages.id) })
    .from(textMessages)
    .where(inWard(textMessages, ward, eq(textMessages.direction, 'in'), ownTexts(presidency)))
    .groupBy(textMessages.threadId)

export function registerMessageRoutes(app: Hono) {
  leaderRoute(app, 'GET /api/portal/my-alerts', 'messages', {}, ({ user, ward }) => myAlerts(ward, user))

  leaderRoute(app, 'PUT /api/portal/my-alerts', 'messages', { input: alertsInput }, async ({ body, user, ward }) => {
    await saveAlerts(ward, user, body)
    return ok
  })

  leaderRoute(app, 'DELETE /api/portal/my-alerts', 'messages', {}, async ({ user, ward }) => {
    await turnOffAlerts(ward, user.id)
    return ok
  })

  leaderRoute(app, 'GET /api/portal/messages', 'messages', {}, async ({ user, ward }) => {
    const presidency = presidencyOf(user.role)
    const [threads, last, newest, reads] = await Promise.all([
      db
        .select({ id: textThreads.id, mobile: textThreads.mobile, memberId: textThreads.memberId, name: members.name })
        .from(textThreads)
        .leftJoin(members, eq(members.id, textThreads.memberId))
        .where(inWard(textThreads, ward)),
      db
        .selectDistinctOn([textMessages.threadId], {
          id: textMessages.id,
          threadId: textMessages.threadId,
          body: textMessages.body,
          pictures: textMessages.pictures,
          direction: textMessages.direction,
          status: textMessages.status,
          at,
        })
        .from(textMessages)
        .where(
          inWard(
            textMessages,
            ward,
            wasKept,
            ownTexts(presidency),
            ne(textMessages.direction, 'event'),
            // A reminder that is still to come isn't the last thing said.
            or(isNull(textMessages.sendAt), lte(textMessages.sendAt, new Date())),
          ),
        )
        .orderBy(textMessages.threadId, desc(at), desc(textMessages.id)),
      newestIn(ward, presidency),
      db.select().from(textReads).where(eq(textReads.userId, user.id)),
    ])
    const newestFirst = last.sort((a, b) => b.at.getTime() - a.at.getTime() || b.id - a.id)
    const byId = new Map(threads.map((t) => [t.id, t]))
    const newestId = new Map(newest.map((n) => [n.threadId, n.id ?? 0]))
    const readTo = new Map(reads.map((r) => [r.threadId, r.lastMessageId]))
    return {
      mode: textingMode(ward),
      threads: newestFirst.flatMap(({ threadId, body, pictures, direction, status, at }) => {
        const thread = byId.get(threadId)
        const unread = (newestId.get(threadId) ?? 0) > (readTo.get(threadId) ?? 0)
        return thread ? [{ ...thread, last: { body, pictures, direction, status, at }, unread }] : []
      }),
    }
  })

  leaderRoute(app, 'POST /api/portal/messages/read', 'messages', {}, async ({ user, ward }) => {
    const rows = (await newestIn(ward, presidencyOf(user.role))).flatMap(({ threadId, id }) =>
      id ? [{ userId: user.id, threadId, lastMessageId: id }] : [],
    )
    if (rows.length > 0) await markRead(rows)
    await settleAlerts(ward, user.id)
    return ok
  })

  leaderRoute(app, 'GET /api/portal/messages/:id', 'messages', {}, async ({ id, user, ward }) => {
    const presidency = presidencyOf(user.role)
    const { agreed, optedOut, textedUs, ...thread } = await threadById(ward, id, presidency)
    // A presidency gets a name and number. Emails, callings and apartments are for those who manage members.
    const member = presidency ? null : await memberDetails(ward, thread.memberId)
    const messages = await db
      .select({
        id: textMessages.id,
        direction: textMessages.direction,
        body: textMessages.body,
        pictures: textMessages.pictures,
        kind: textMessages.kind,
        status: textMessages.status,
        errorCode: textMessages.errorCode,
        sendAt: textMessages.sendAt,
        createdAt: textMessages.createdAt,
        authorName: portalUsers.name,
      })
      .from(textMessages)
      .leftJoin(portalUsers, eq(portalUsers.id, textMessages.authorId))
      .where(inWard(textMessages, ward, eq(textMessages.threadId, id), wasKept, ownTexts(presidency)))
      .orderBy(desc(at), desc(textMessages.id))
      .limit(MOST_MESSAGES)
    return { ...thread, member, messages: messages.reverse(), blocked: whyNoReply({ agreed, optedOut, textedUs }) ?? whyNotInTest(ward, thread.mobile) }
  })

  leaderRoute(app, 'POST /api/portal/messages/:id', 'messages', { input: replyInput }, async ({ id, body, user, ward }) => {
    if (textingMode(ward) === 'off') throw unavailable('Texting isn’t set up yet.')
    const presidency = presidencyOf(user.role)
    const thread = await threadById(ward, id, presidency)
    const blocked = whyNoReply(thread) ?? whyNotInTest(ward, thread.mobile)
    if (blocked) throw conflict(`You can’t text them: ${NO_TEXT_REASONS[blocked]}.`)
    // If Twilio refuses it, the conversation shows it wasn't sent and why.
    const status = await sendText({
      ward,
      mobile: thread.mobile,
      body: body.body,
      kind: 'person',
      talking: true,
      authorId: user.id,
      organization: presidency,
    })
    if (status === null) throw conflict(`You can’t text them: ${NO_TEXT_REASONS.opted_out}.`)
    return ok
  })

  leaderRoute(app, 'POST /api/portal/messages/:id/read', 'messages', { input: readInput }, async ({ id, body, user, ward }) => {
    await threadById(ward, id, presidencyOf(user.role))
    await markRead([{ userId: user.id, threadId: id, lastMessageId: body.lastMessageId }])
    await settleAlerts(ward, user.id)
    return ok
  })

  leaderRoute(app, 'GET /api/portal/texts/:id/media', 'messages', {}, async ({ id, user, ward }) => {
    const sid = await textWithMedia(ward, id, presidencyOf(user.role))
    if (!sid) return []
    const media = await listMedia(sid)
    if (!media) throw unavailable('We couldn’t get this from Twilio.')
    return media
  })

  leaderRoute(app, 'GET /api/portal/texts/:id/media/file', 'messages', {}, async ({ c, id, user, ward }) => {
    const sid = await textWithMedia(ward, id, presidencyOf(user.role))
    const file = c.req.query('file') ?? ''
    // Twilio's ids for files all look like this, so nothing else can be asked for.
    if (!sid || !/^ME[0-9a-f]{32}$/.test(file)) throw notFound('Not found')
    const found = await readMedia(sid, file, c.req.header('Range'))
    if (!found) throw notFound('Not found')
    return found
  })

  leaderRoute(app, 'PUT /api/portal/messages/:id/member', 'match_numbers', { input: linkInput }, async ({ id, body, ward }) => {
    if (body.memberId !== null) {
      only(
        await db.select({ id: members.id }).from(members).where(inWard(members, ward, eq(members.id, body.memberId))),
        'That member no longer exists.',
      )
    }
    only(
      await db
        .update(textThreads)
        .set({ memberId: body.memberId })
        .where(inWard(textThreads, ward, eq(textThreads.id, id)))
        .returning({ id: textThreads.id }),
      'That conversation no longer exists.',
    )
    return ok
  })
}
