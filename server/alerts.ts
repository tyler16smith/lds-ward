import { and, asc, eq, gt, inArray, isNotNull, ne, sql } from 'drizzle-orm'
import type { SessionUser } from '../shared/contract.ts'
import { firstName } from '../shared/outreach.ts'
import { can, presidencyOf, ROLES } from '../shared/permissions.ts'
import {
  alertsOnText,
  alertText,
  formatMobile,
  isQuickAnswer,
  moreAlertsText,
  NO_TEXT_REASONS,
  toMobile,
  wrongWayText,
  type Organization,
} from '../shared/texting.ts'
import { db } from './db.ts'
import { conflict, unavailable } from './http.ts'
import type { Presidency } from './presidency.ts'
import { limit } from './rate-limit.ts'
import { appointments, members, portalUsers, textMessages, textReads, textThreads } from './schema.ts'
import { isOptedOut } from './texting.ts'
import { cancelText, canText, createText, isReal, textingMode, whyNotInTest } from './twilio.ts'
import { inWard, settingsOf, wardUrl, type Ward } from './ward.ts'

/**
 * Texts a leader when someone replies. An alert says who, never what they wrote, and links to the conversation.
 * Nobody gets a second one about a conversation they haven't opened. When many people reply at once, a leader
 * gets one alert now and one more later for the rest.
 */

/** At least this long between two alerts to one leader. Twilio can't schedule a text less than 15 minutes ahead. */
const APART_MINUTES = 30
const SOONEST_MINUTES = 16
/** How long a text from a leader is taken as an answer to their last alert. */
const ANSWER_DAYS = 7

const isUser = (ward: Ward, id: number) => inWard(portalUsers, ward, eq(portalUsers.id, id))
/** Accounts that share a backup: one presidency's, or everyone who isn't in one. */
const inGroupOf = (presidency: Presidency) =>
  inArray(portalUsers.role, ([...ROLES, 'site_owner'] as const).filter((role) => can(role, 'messages') && presidencyOf(role) === presidency))

// Their own settings

export async function myAlerts(ward: Ward, user: Pick<SessionUser, 'id' | 'role'>) {
  const [[me], [other]] = await Promise.all([
    db.select().from(portalUsers).where(isUser(ward, user.id)),
    db
      .select({ name: portalUsers.name })
      .from(portalUsers)
      .where(
        inWard(
          portalUsers,
          ward,
          inGroupOf(presidencyOf(user.role)),
          ne(portalUsers.id, user.id),
          eq(portalUsers.alertBackup, true),
          isNotNull(portalUsers.alertsOkAt),
        ),
      )
      .orderBy(asc(portalUsers.id))
      .limit(1),
  ])
  return {
    mode: textingMode(ward),
    mobile: me.alertMobile,
    on: me.alertsOkAt !== null,
    stopped: me.alertMobile !== null && (await isOptedOut(ward, me.alertMobile)),
    backup: me.alertBackup,
    otherBackup: other?.name ?? null,
  }
}

/** Turns alerts on or changes them. A new number gets a text first, so a wrong one is noticed right away. */
export async function saveAlerts(ward: Ward, user: Pick<SessionUser, 'id' | 'role'>, input: { phone: string; backup: boolean }) {
  if (textingMode(ward) === 'off') throw unavailable('Texting isn’t set up yet.')
  const mobile = toMobile(input.phone)!
  if (whyNotInTest(ward, mobile)) throw conflict(`We can’t text you: ${NO_TEXT_REASONS.testing}.`)
  if (await isOptedOut(ward, mobile)) {
    throw conflict('That number replied STOP to the ward. Text START to the ward’s number from it, then try again.')
  }
  const [me] = await db.select().from(portalUsers).where(isUser(ward, user.id))
  if ((!me.alertsOkAt || me.alertMobile !== mobile) && isReal(mobile)) {
    await limit('alerts-on', String(user.id), { max: 5, minutes: 60 })
    const { wardName } = await settingsOf(ward)
    const { ok } = await createText({ to: mobile, body: alertsOnText(wardName), sendAt: null })
    if (!ok) throw unavailable('We couldn’t text that number. Check it and try again.')
  }
  await db
    .update(portalUsers)
    .set({ alertMobile: mobile, alertsOkAt: me.alertsOkAt && me.alertMobile === mobile ? me.alertsOkAt : new Date(), alertBackup: input.backup })
    .where(isUser(ward, user.id))
  // One backup for each group, so nobody pays for the same alert twice.
  if (input.backup) {
    await db
      .update(portalUsers)
      .set({ alertBackup: false })
      .where(inWard(portalUsers, ward, inGroupOf(presidencyOf(user.role)), ne(portalUsers.id, user.id), eq(portalUsers.alertBackup, true)))
  }
}

export async function turnOffAlerts(ward: Ward, userId: number) {
  const [me] = await db.select().from(portalUsers).where(isUser(ward, userId))
  await db
    .update(portalUsers)
    .set({ alertMobile: null, alertsOkAt: null, alertBackup: false, alertedAt: null, alertSid: null })
    .where(isUser(ward, userId))
  // Twilio refuses if it already went, which is fine.
  if (me.alertSid) await cancelText(me.alertSid)
}

// Alerting

/** A reply that was just saved. */
export type Reply = {
  id: number
  threadId: number
  /** Whose reply it is. Null is the bishopric's. */
  organization: Organization | null
  /** Our text they were answering, if there was one. */
  answering: number | null
  /** More than one group had texted them. */
  unclear: boolean
}

/** Who hears about a reply: whoever wrote the text it answers, or whose appointment that was about, or their group's backup. */
async function whoHears(ward: Ward, from: string, { organization, unclear }: Reply, answered?: { authorId: number | null; leaderId: number | null }) {
  const accounts = await db
    .select()
    .from(portalUsers)
    .where(inWard(portalUsers, ward, isNotNull(portalUsers.alertsOkAt), isNotNull(portalUsers.alertMobile)))
    .orderBy(asc(portalUsers.id))
  // An account can change roles after sending a text. Only someone who can open the reply hears of it.
  const able = accounts.filter((a) => can(a.role, 'messages') && presidencyOf(a.role) === organization && a.alertMobile !== from)
  const sender =
    able.find((a) => a.id === answered?.authorId) ??
    (answered?.leaderId ? able.find((a) => a.leaderId === answered.leaderId) : undefined)
  const backup = able.find((a) => a.alertBackup)
  const user = unclear ? (backup ?? sender) : (sender ?? backup)
  return user && { user, toThem: !unclear && user === sender }
}

/**
 * Tells one leader about a reply. It never throws, because the reply is saved whether or not anyone is told,
 * and Twilio only needs to know we have it.
 */
export async function alertLeader(ward: Ward, from: string, reply: Reply & { body: string; pictures: number }) {
  try {
    const [answered] = reply.answering
      ? await db
          .select({ body: textMessages.body, authorId: textMessages.authorId, leaderId: appointments.leaderId })
          .from(textMessages)
          .leftJoin(appointments, eq(appointments.id, textMessages.appointmentId))
          .where(inWard(textMessages, ward, eq(textMessages.id, reply.answering)))
      : []
    if (reply.pictures === 0 && isQuickAnswer(reply.body, answered?.body ?? null)) return
    const found = await whoHears(ward, from, reply, answered)
    if (!found) return
    const { user, toThem } = found
    const mobile = user.alertMobile!
    if (!canText(ward, mobile) || (await isOptedOut(ward, mobile))) return

    // Both of these are claimed in one statement each, so replies that arrive together send one alert.
    const claimed = await db
      .insert(textReads)
      .values({ userId: user.id, threadId: reply.threadId, lastMessageId: 0, alertedMessageId: reply.id })
      .onConflictDoUpdate({
        target: [textReads.userId, textReads.threadId],
        set: { alertedMessageId: reply.id },
        setWhere: sql`COALESCE(${textReads.alertedMessageId}, 0) <= ${textReads.lastMessageId}`,
      })
      .returning({ userId: textReads.userId })
    if (claimed.length === 0) return
    const [turn] = await db
      .update(portalUsers)
      .set({
        alertedAt: sql`CASE WHEN ${portalUsers.alertedAt} > now() - make_interval(mins => ${APART_MINUTES}::int)
          THEN GREATEST(now() + make_interval(mins => ${SOONEST_MINUTES}::int), ${portalUsers.alertedAt} + make_interval(mins => ${APART_MINUTES}::int))
          ELSE now() END`,
        alertSid: null,
      })
      // One that's still to come covers this reply too.
      .where(and(isUser(ward, user.id), sql`(${portalUsers.alertedAt} IS NULL OR ${portalUsers.alertedAt} <= now())`))
      .returning({ at: portalUsers.alertedAt, later: sql<boolean>`${portalUsers.alertedAt} > now()` })
    if (!turn || !isReal(mobile)) return

    if (turn.later) {
      const { sid } = await createText({ to: mobile, body: moreAlertsText(wardUrl(ward, '/portal/messages')), sendAt: turn.at })
      await db.update(portalUsers).set({ alertSid: sid }).where(isUser(ward, user.id))
      return
    }
    const [thread] = await db
      .select({ name: members.name })
      .from(textThreads)
      .leftJoin(members, eq(members.id, textThreads.memberId))
      .where(inWard(textThreads, ward, eq(textThreads.id, reply.threadId)))
    const who = thread?.name ? firstName(thread.name) : formatMobile(from)
    const { ok, errorCode } = await createText({
      to: mobile,
      body: alertText(who, toThem, wardUrl(ward, `/portal/messages?thread=${reply.threadId}`)),
      sendAt: null,
    })
    if (!ok) console.error(`Alert about text ${reply.id} not accepted: Twilio error ${errorCode ?? 'unknown'}`)
  } catch (err) {
    console.error(`Alerting about text ${reply.id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
  }
}

/** Once a leader has opened everything we'd tell them about, takes back an alert that hasn't gone yet. */
export async function settleAlerts(ward: Ward, userId: number) {
  const [me] = await db
    .select({ sid: portalUsers.alertSid })
    .from(portalUsers)
    .where(and(isUser(ward, userId), sql`${portalUsers.alertedAt} > now()`))
  if (!me?.sid) return
  const unopened = db
    .select({ id: textReads.userId })
    .from(textReads)
    .where(and(eq(textReads.userId, userId), gt(textReads.alertedMessageId, textReads.lastMessageId)))
  const settled = await db
    .update(portalUsers)
    // As if the last one went a while ago, so the next reply is told right away.
    .set({ alertedAt: sql`now() - make_interval(mins => ${APART_MINUTES}::int)`, alertSid: null })
    .where(and(isUser(ward, userId), eq(portalUsers.alertSid, me.sid), sql`NOT EXISTS (${unopened})`))
    .returning({ id: portalUsers.id })
  if (settled.length > 0) await cancelText(me.sid)
}

/**
 * Whether this text is a leader answering an alert, which would otherwise look like a text to the ward.
 * It is if the last thing we sent them was an alert. `say` is what to tell them, or null after a "thanks".
 */
export async function answeredAlert(ward: Ward, mobile: string, body: string | null) {
  const [leader] = await db
    .select({ id: portalUsers.id })
    .from(portalUsers)
    .where(
      inWard(
        portalUsers,
        ward,
        eq(portalUsers.alertMobile, mobile),
        isNotNull(portalUsers.alertsOkAt),
        sql`${portalUsers.alertedAt} > now() - make_interval(days => ${ANSWER_DAYS}::int)`,
        sql`NOT EXISTS (
          SELECT 1 FROM text_messages t JOIN text_threads h ON h.id = t.thread_id
          WHERE h.ward_id = ${ward.id} AND h.mobile = ${mobile} AND t.direction = 'out'
            AND t.status NOT IN ('failed', 'cancelling', 'cancelled')
            AND COALESCE(t.send_at, t.created_at) BETWEEN ${portalUsers.alertedAt} AND now()
        )`,
      ),
    )
    .limit(1)
  if (!leader) return null
  if (body !== null && isQuickAnswer(body, null)) return { say: null }
  return { say: isReal(mobile) ? wrongWayText(wardUrl(ward, '/portal/messages')) : null }
}
