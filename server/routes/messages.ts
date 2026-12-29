import { asc, desc, eq, inArray, isNotNull, isNull, lte, max, ne, notInArray, or, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import type { SessionUser } from '../../shared/contract.ts'
import { alertsInput, assignInput, doneInput, linkInput, readAllInput, readInput, replyInput } from '../../shared/inputs.ts'
import { canOpenInbox, presidencyOf } from '../../shared/permissions.ts'
import { sameName } from '../../shared/outreach.ts'
import { isTurnedOff, NO_TEXT_REASONS, readerOf, whyNoReply, type NumberGroup } from '../../shared/texting.ts'
import { callingsByMember } from '../callings.ts'
import { db } from '../db.ts'
import { conflict, notFound, only, unavailable } from '../http.ts'
import { whyHeld, whyPaused } from '../pauses.ts'
import type { Presidency } from '../presidency.ts'
import { leaderRoute } from '../route.ts'
import { myAlerts, saveAlerts, settleAlerts, turnOffAlerts } from '../alerts.ts'
import { heGroupMembers, members, portalUsers, textLog, textMessages, textReads, textThreads } from '../schema.ts'
import { kindOf, readMedia } from '../bird.ts'
import { signupFor } from '../signups.ts'
import { textingMode, whyNotInTest } from '../sms.ts'
import { isOptedOut, sendText, sharedNames } from '../texting.ts'
import { inWard, type Ward } from '../ward.ts'
import { checkWords, FREEFORM_OFF, freeformAllowed } from '../writing.ts'

const ok = { ok: true } as const

/** When a text went, or will go. */
const at = sql<Date>`COALESCE(${textMessages.sendAt}, ${textMessages.createdAt})`.mapWith(textMessages.createdAt)

/** The newest messages a conversation shows. A year of texts with one person is nowhere near this. */
const MOST_MESSAGES = 500

// A cancelled reminder never reached them, so it isn't part of the conversation.
const wasKept = notInArray(textMessages.status, ['cancelled'])

/** The newest text from them. Zero if they never texted, so a conversation we started can be done too. */
const newestReply = sql`(SELECT COALESCE(max(m.id), 0) FROM text_messages m WHERE m.thread_id = ${textThreads.id} AND m.direction = 'in')`

/** The conversations a presidency can open: the ones on its own number. */
const ownThreads = (presidency: Presidency) => (presidency ? eq(textThreads.numberGroup, presidency) : undefined)
/** The texts in them. */
const ownTexts = (ward: Ward, presidency: Presidency) =>
  presidency
    ? inArray(textMessages.threadId, db.select({ id: textThreads.id }).from(textThreads).where(inWard(textThreads, ward, ownThreads(presidency))))
    : undefined

async function threadById(ward: Ward, id: number, presidency: Presidency) {
  const { linked, ...thread } = only(
    await db
      .select({
        id: textThreads.id,
        mobile: textThreads.mobile,
        group: textThreads.numberGroup,
        memberId: textThreads.memberId,
        assignedTo: textThreads.assignedTo,
        linked: members.name,
        textedUs: sql<boolean>`EXISTS (SELECT 1 FROM text_messages m WHERE m.thread_id = ${textThreads.id} AND m.direction = 'in')`,
        done: sql<boolean>`COALESCE(${textThreads.doneMessageId} >= ${newestReply}, false)`,
      })
      .from(textThreads)
      .leftJoin(members, eq(members.id, textThreads.memberId))
      .where(inWard(textThreads, ward, eq(textThreads.id, id), ownThreads(presidency))),
    'That conversation no longer exists.',
  )
  const [optedOut, signup, shared] = await Promise.all([
    isOptedOut(thread.group, thread.mobile),
    signupFor(ward, thread.mobile),
    linked === null ? sharedNames(ward, [thread.mobile]) : null,
  ])
  const turnedOff = signup !== null && isTurnedOff(signup, thread.group, 'direct')
  return { ...thread, name: linked ?? shared?.get(thread.mobile) ?? null, optedOut, agreed: signup !== null, turnedOff }
}

/** Bird's id for a text someone can see, and the files that came with it. */
async function textWithMedia(ward: Ward, id: number, presidency: Presidency) {
  return only(
    await db
      .select({ providerId: textMessages.providerId, media: textMessages.media })
      .from(textMessages)
      .where(inWard(textMessages, ward, eq(textMessages.id, id), wasKept, ownTexts(ward, presidency))),
    'That text no longer exists.',
  )
}

/** Who can look after a conversation: everyone here who can open it. */
async function whoCanOpen(ward: Ward, group: NumberGroup) {
  const accounts = await db
    .select({ id: portalUsers.id, name: portalUsers.name, role: portalUsers.role })
    .from(portalUsers)
    .where(inWard(portalUsers, ward, isNull(portalUsers.releasedAt)))
    .orderBy(asc(portalUsers.name))
  return accounts.filter(({ role }) => canOpenInbox(role, group)).map(({ id, name }) => ({ id, name }))
}

/** The page checks for new texts every few seconds, so looking at one for a while counts once an hour. */
const logView = (ward: Ward, threadId: number, user: Pick<SessionUser, 'id' | 'name'>) =>
  db.execute(sql`
    INSERT INTO text_log (ward_id, thread_id, user_id, user_name, action)
    SELECT ${ward.id}::int, ${threadId}::int, ${user.id}::int, ${user.name}::text, 'viewed'
    WHERE NOT EXISTS (
      SELECT 1 FROM text_log WHERE ward_id = ${ward.id} AND thread_id = ${threadId} AND user_id = ${user.id} AND action = 'viewed'
        AND at > now() - interval '1 hour'
    )
  `)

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
    .where(inWard(textMessages, ward, eq(textMessages.direction, 'in'), ownTexts(ward, presidency)))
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
        .select({
          id: textThreads.id,
          mobile: textThreads.mobile,
          group: textThreads.numberGroup,
          memberId: textThreads.memberId,
          name: members.name,
          assigned: portalUsers.name,
          mine: sql<boolean>`COALESCE(${textThreads.assignedTo} = ${user.id}, false)`,
          doneTo: textThreads.doneMessageId,
        })
        .from(textThreads)
        .leftJoin(members, eq(members.id, textThreads.memberId))
        .leftJoin(portalUsers, eq(portalUsers.id, textThreads.assignedTo))
        .where(inWard(textThreads, ward, ownThreads(presidency))),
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
            ownTexts(ward, presidency),
            ne(textMessages.direction, 'event'),
            // A reminder that is still to come isn't the last thing said.
            or(isNull(textMessages.sendAt), lte(textMessages.sendAt, new Date())),
          ),
        )
        .orderBy(textMessages.threadId, desc(at), desc(textMessages.id)),
      newestIn(ward, presidency),
      db.select().from(textReads).where(eq(textReads.userId, user.id)),
    ])
    const shared = await sharedNames(ward, threads.filter((t) => t.memberId === null).map((t) => t.mobile))
    const newestFirst = last.sort((a, b) => b.at.getTime() - a.at.getTime() || b.id - a.id)
    const byId = new Map(threads.map((t) => [t.id, t]))
    const newestId = new Map(newest.map((n) => [n.threadId, n.id ?? 0]))
    const readTo = new Map(reads.map((r) => [r.threadId, r.lastMessageId]))
    return {
      mode: textingMode(ward),
      threads: newestFirst.flatMap(({ threadId, body, pictures, direction, status, at }) => {
        const thread = byId.get(threadId)
        const unread = (newestId.get(threadId) ?? 0) > (readTo.get(threadId) ?? 0)
        if (!thread) return []
        const { doneTo, name, ...rest } = thread
        const done = doneTo !== null && doneTo >= (newestId.get(threadId) ?? 0)
        return [{ ...rest, name: name ?? shared.get(rest.mobile) ?? null, last: { body, pictures, direction, status, at }, unread, done }]
      }),
    }
  })

  leaderRoute(app, 'POST /api/portal/messages/read', 'messages', { input: readAllInput }, async ({ body, user, ward }) => {
    const presidency = presidencyOf(user.role)
    const here = await db
      .select({ id: textThreads.id })
      .from(textThreads)
      .where(inWard(textThreads, ward, ownThreads(presidency), body.group ? eq(textThreads.numberGroup, body.group) : undefined))
    const ids = new Set(here.map((t) => t.id))
    const rows = (await newestIn(ward, presidency)).flatMap(({ threadId, id }) =>
      id && ids.has(threadId) ? [{ userId: user.id, threadId, lastMessageId: id }] : [],
    )
    if (rows.length > 0) await markRead(rows)
    await settleAlerts(ward, user.id)
    return ok
  })

  leaderRoute(app, 'GET /api/portal/messages/:id', 'messages', {}, async ({ id, user, ward }) => {
    const presidency = presidencyOf(user.role)
    const { agreed, optedOut, textedUs, turnedOff, ...thread } = await threadById(ward, id, presidency)
    const [paused, member, leaders] = await Promise.all([
      whyPaused({ ward, group: thread.group, leaders: [user.id] }),
      // A presidency gets a name and number. Emails, callings and apartments are for those who manage members.
      presidency ? null : memberDetails(ward, thread.memberId),
      whoCanOpen(ward, thread.group),
      logView(ward, id, user),
    ])
    const messages = await db
      .select({
        id: textMessages.id,
        direction: textMessages.direction,
        body: textMessages.body,
        pictures: textMessages.pictures,
        kind: textMessages.kind,
        status: textMessages.status,
        error: textMessages.error,
        sendAt: textMessages.sendAt,
        createdAt: textMessages.createdAt,
        authorName: portalUsers.name,
      })
      .from(textMessages)
      .leftJoin(portalUsers, eq(portalUsers.id, textMessages.authorId))
      .where(inWard(textMessages, ward, eq(textMessages.threadId, id), wasKept))
      .orderBy(desc(at), desc(textMessages.id))
      .limit(MOST_MESSAGES)
    return { ...thread, freeform: freeformAllowed(), member, leaders, messages: messages.reverse(), blocked: whyNoReply({ agreed, optedOut, textedUs, turnedOff }) ?? whyNotInTest(ward, thread.mobile) ?? (paused ? 'paused' : null) }
  })

  leaderRoute(app, 'POST /api/portal/messages/:id', 'messages', { input: replyInput }, async ({ id, body, user, ward }) => {
    if (textingMode(ward) === 'off') throw unavailable('Texting isn’t set up yet.')
    const presidency = presidencyOf(user.role)
    const thread = await threadById(ward, id, presidency)
    if (!freeformAllowed()) throw conflict(FREEFORM_OFF)
    checkWords(ward, body.body, { group: thread.group, author: user.name })
    const blocked = whyNoReply(thread) ?? whyNotInTest(ward, thread.mobile)
    if (blocked) throw conflict(`You can’t text them: ${NO_TEXT_REASONS[blocked]}.`)
    const held = await whyHeld({ ward, group: thread.group, leaders: [user.id] }, user.id)
    if (held) throw conflict(held)
    // If Bird refuses it, the conversation shows it wasn't sent and why.
    const status = await sendText({
      ward,
      mobile: thread.mobile,
      body: body.body,
      kind: 'person',
      // Someone who texted us gets an answer even with direct messages off.
      category: thread.textedUs ? null : 'direct',
      talking: true,
      authorId: user.id,
      organization: readerOf(thread.group),
      group: thread.group,
    })
    if (status === null) throw conflict(`You can’t text them: ${NO_TEXT_REASONS.opted_out}.`)
    await db.insert(textLog).values({ wardId: ward.id, threadId: id, userId: user.id, userName: user.name, action: 'sent' })
    return ok
  })

  leaderRoute(app, 'POST /api/portal/messages/:id/read', 'messages', { input: readInput }, async ({ id, body, user, ward }) => {
    await threadById(ward, id, presidencyOf(user.role))
    await markRead([{ userId: user.id, threadId: id, lastMessageId: body.lastMessageId }])
    await settleAlerts(ward, user.id)
    return ok
  })

  leaderRoute(app, 'PUT /api/portal/messages/:id/assign', 'messages', { input: assignInput }, async ({ id, body, user, ward }) => {
    const { group } = await threadById(ward, id, presidencyOf(user.role))
    if (body.userId !== null && !(await whoCanOpen(ward, group)).some((leader) => leader.id === body.userId)) {
      throw notFound('That leader can’t open this conversation.')
    }
    await db.update(textThreads).set({ assignedTo: body.userId }).where(inWard(textThreads, ward, eq(textThreads.id, id)))
    return ok
  })

  leaderRoute(app, 'PUT /api/portal/messages/:id/done', 'messages', { input: doneInput }, async ({ id, body, user, ward }) => {
    await threadById(ward, id, presidencyOf(user.role))
    await db.update(textThreads).set({ doneMessageId: body.doneTo }).where(inWard(textThreads, ward, eq(textThreads.id, id)))
    return ok
  })

  leaderRoute(app, 'GET /api/portal/texts/:id/media', 'messages', {}, async ({ id, user, ward }) => {
    const { media } = await textWithMedia(ward, id, presidencyOf(user.role))
    return (media ?? []).map((file) => ({ file: file.id, kind: kindOf(file.type) }))
  })

  leaderRoute(app, 'GET /api/portal/texts/:id/media/file', 'messages', {}, async ({ c, id, user, ward }) => {
    const { providerId, media } = await textWithMedia(ward, id, presidencyOf(user.role))
    // Only a file that came with this text.
    const file = media?.find((m) => m.id === c.req.query('file'))
    if (!providerId || !file) throw notFound('Not found')
    const found = await readMedia(providerId, file.id, c.req.header('Range'))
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
    // The same phone on our other numbers is the same person.
    const { mobile } = only(
      await db.select({ mobile: textThreads.mobile }).from(textThreads).where(inWard(textThreads, ward, eq(textThreads.id, id))),
      'That conversation no longer exists.',
    )
    await db.update(textThreads).set({ memberId: body.memberId }).where(inWard(textThreads, ward, eq(textThreads.mobile, mobile)))
    return ok
  })
}
