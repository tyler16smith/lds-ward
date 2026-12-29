import { and, asc, eq, gt, inArray, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm'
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
  numberFor,
  toMobile,
  wrongWayText,
  type NumberGroup,
  type Organization,
} from '../shared/texting.ts'
import { db } from './db.ts'
import { conflict, unavailable } from './http.ts'
import type { Presidency } from './presidency.ts'
import { limit } from './rate-limit.ts'
import { appointments, members, portalUsers, textMessages, textReads, textThreads, wards } from './schema.ts'
import { isOptedOut, sharedNames } from './texting.ts'
import { canText, isReal, sendSms, textingMode, whyNotInTest } from './sms.ts'
import { inWard, settingsOf, wardColumns, wardUrl, type Ward } from './ward.ts'

/**
 * Texts a leader when someone replies. An alert says who, never what they wrote, and links to the conversation.
 * Nobody gets a second one about a conversation they haven't opened. When many people reply at once, a leader
 * gets one alert now and one more later for the rest.
 */

/** At least this long between two alerts to one leader. */
const APART_MINUTES = 30
/** How long a text from a leader is taken as an answer to their last alert. */
const ANSWER_DAYS = 7

const isUser = (ward: Ward, id: number) => inWard(portalUsers, ward, eq(portalUsers.id, id))
/** Accounts that share a backup: one presidency's, or everyone who isn't in one. */
const inGroupOf = (presidency: Presidency) =>
  inArray(portalUsers.role, ([...ROLES, 'site_owner'] as const).filter((role) => can(role, 'messages') && presidencyOf(role) === presidency))

/** An alert comes from the leader's own group's number, so an answer to it comes back there. */
const sendAlert = (ward: Ward, role: SessionUser['role'], to: string, body: string) =>
  sendSms({ ward, group: numberFor(presidencyOf(role)), to, body, key: crypto.randomUUID() })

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
          isNull(portalUsers.releasedAt),
        ),
      )
      .orderBy(asc(portalUsers.id))
      .limit(1),
  ])
  return {
    mode: textingMode(ward),
    mobile: me.alertMobile,
    on: me.alertsOkAt !== null,
    stopped: me.alertMobile !== null && (await isOptedOut(numberFor(presidencyOf(user.role)), me.alertMobile)),
    backup: me.alertBackup,
    otherBackup: other?.name ?? null,
  }
}

/** Turns alerts on or changes them. A new number gets a text first, so a wrong one is noticed right away. */
export async function saveAlerts(ward: Ward, user: Pick<SessionUser, 'id' | 'role'>, input: { phone: string; backup: boolean }) {
  if (textingMode(ward) === 'off') throw unavailable('Texting isn’t set up yet.')
  const mobile = toMobile(input.phone)!
  if (whyNotInTest(ward, mobile)) throw conflict(`We can’t text you: ${NO_TEXT_REASONS.testing}.`)
  const group = numberFor(presidencyOf(user.role))
  if (await isOptedOut(group, mobile)) {
    throw conflict('That number replied STOP to us. Text START to the same number from it, then try again.')
  }
  const [me] = await db.select().from(portalUsers).where(isUser(ward, user.id))
  if ((!me.alertsOkAt || me.alertMobile !== mobile) && isReal(mobile)) {
    await limit('alerts-on', String(user.id), { max: 5, minutes: 60 })
    const { wardName } = await settingsOf(ward)
    const { answer } = await sendAlert(ward, user.role, mobile, alertsOnText(wardName, group))
    if (answer !== 'accepted') throw unavailable('We couldn’t text that number. Check it and try again.')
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
  await db
    .update(portalUsers)
    .set({ alertMobile: null, alertsOkAt: null, alertBackup: false, alertedAt: null, alertWaiting: false })
    .where(isUser(ward, userId))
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
  /** The leader looking after the conversation. */
  assignedTo: number | null
}

/** Who hears about a reply: whoever looks after the conversation, or wrote the text it answers, or whose appointment that was about, or their group's backup. */
async function whoHears(ward: Ward, from: string, { organization, assignedTo }: Reply, answered?: { authorId: number | null; leaderId: number | null }) {
  const accounts = await db
    .select()
    .from(portalUsers)
    .where(inWard(portalUsers, ward, isNull(portalUsers.releasedAt), isNotNull(portalUsers.alertsOkAt), isNotNull(portalUsers.alertMobile)))
    .orderBy(asc(portalUsers.id))
  // An account can change roles after sending a text. Only someone who can open the reply hears of it.
  const others = accounts.filter((a) => can(a.role, 'messages') && a.alertMobile !== from)
  const able = others.filter((a) => presidencyOf(a.role) === organization)
  // The bishopric can look after a presidency's conversation, and then they hear about it.
  const assigned = others.find((a) => a.id === assignedTo && [null, organization].includes(presidencyOf(a.role)))
  const sender =
    able.find((a) => a.id === answered?.authorId) ??
    (answered?.leaderId ? able.find((a) => a.leaderId === answered.leaderId) : undefined)
  const backup = able.find((a) => a.alertBackup)
  const user = assigned ?? sender ?? backup
  return user && { user, toThem: user === sender }
}

/**
 * Tells one leader about a reply. It never throws, because the reply is saved whether or not anyone is told,
 * and Bird only needs to know we have it.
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
    if (!canText(ward, mobile) || (await isOptedOut(numberFor(presidencyOf(user.role)), mobile))) return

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
          THEN ${portalUsers.alertedAt} + make_interval(mins => ${APART_MINUTES}::int) ELSE now() END`,
        alertWaiting: sql`COALESCE(${portalUsers.alertedAt} > now() - make_interval(mins => ${APART_MINUTES}::int), false)`,
      })
      // One that's still to come covers this reply too.
      // Unless it's an hour late, so a job that isn't running can't silence alerts for good.
      .where(and(isUser(ward, user.id), sql`(NOT ${portalUsers.alertWaiting} OR ${portalUsers.alertedAt} < now() - interval '1 hour')`))
      .returning({ later: portalUsers.alertWaiting })
    // sendDueAlerts() sends a later one.
    if (!turn || turn.later || !isReal(mobile)) return

    const [thread] = await db
      .select({ name: members.name })
      .from(textThreads)
      .leftJoin(members, eq(members.id, textThreads.memberId))
      .where(inWard(textThreads, ward, eq(textThreads.id, reply.threadId)))
    const who = thread?.name ? firstName(thread.name) : ((await sharedNames(ward, [from])).get(from) ?? formatMobile(from))
    const link = wardUrl(ward, `/portal/messages?thread=${reply.threadId}`)
    const { answer } = await sendAlert(ward, user.role, mobile, alertText(who, toThem, link))
    if (answer !== 'accepted') console.error(`Alert about text ${reply.id} not accepted: ${answer}`)
  } catch (err) {
    console.error(`Alerting about text ${reply.id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
  }
}

/** Sends the alerts that waited their turn. Claiming them is one statement, so two runs never send the same one. */
export async function sendDueAlerts() {
  // Every ward's, because no leader is asking.
  const due = await db
    .update(portalUsers)
    .set({ alertWaiting: false })
    .from(wards)
    .where(and(eq(wards.id, portalUsers.wardId), eq(portalUsers.alertWaiting, true), isNull(portalUsers.releasedAt), lte(portalUsers.alertedAt, sql`now()`), isNotNull(portalUsers.alertMobile)))
    .returning({ mobile: portalUsers.alertMobile, role: portalUsers.role, ward: wardColumns })
  let sent = 0
  for (const { mobile, role, ward } of due) {
    if (!mobile || !can(role, 'messages') || !canText(ward, mobile) || !isReal(mobile)) continue
    if (await isOptedOut(numberFor(presidencyOf(role)), mobile)) continue
    const { answer } = await sendAlert(ward, role, mobile, moreAlertsText(wardUrl(ward, '/portal/messages')))
    if (answer === 'accepted') sent++
    else console.error(`A waiting alert was not accepted: ${answer}`)
  }
  return sent
}

/** Once a leader has opened everything we'd tell them about, takes back an alert that hasn't gone yet. */
export async function settleAlerts(ward: Ward, userId: number) {
  const unopened = db
    .select({ id: textReads.userId })
    .from(textReads)
    .where(and(eq(textReads.userId, userId), gt(textReads.alertedMessageId, textReads.lastMessageId)))
  await db
    .update(portalUsers)
    // As if the last one went a while ago, so the next reply is told right away.
    .set({ alertedAt: sql`now() - make_interval(mins => ${APART_MINUTES}::int)`, alertWaiting: false })
    .where(and(isUser(ward, userId), eq(portalUsers.alertWaiting, true), sql`NOT EXISTS (${unopened})`))
}

/**
 * Whether this text is a leader answering an alert, in any ward because the number doesn't say which. It
 * would otherwise look like a text to the ward. It is if the last thing this number sent them was an alert. `say` is what to tell them, or null after a "thanks".
 */
export async function answeredAlert(group: NumberGroup, mobile: string, body: string | null) {
  const leaders = await db
    .select({ role: portalUsers.role, ward: wardColumns })
    .from(portalUsers)
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(
      and(
        eq(portalUsers.alertMobile, mobile),
        isNotNull(portalUsers.alertsOkAt),
        isNull(portalUsers.releasedAt),
        sql`${portalUsers.alertedAt} > now() - make_interval(days => ${ANSWER_DAYS}::int)`,
        sql`NOT EXISTS (
          SELECT 1 FROM text_messages t JOIN text_threads h ON h.id = t.thread_id
          WHERE h.mobile = ${mobile} AND t.direction = 'out'
            AND t.number_group = ${group} AND t.status NOT IN ('failed', 'waiting', 'cancelled')
            AND COALESCE(t.send_at, t.created_at) BETWEEN ${portalUsers.alertedAt} AND now()
        )`,
      ),
    )
  const found = leaders.find(({ role }) => numberFor(presidencyOf(role)) === group)
  if (!found) return null
  if (body !== null && isQuickAnswer(body, null)) return { say: null }
  return { say: isReal(mobile) ? wrongWayText(wardUrl(found.ward, '/portal/messages')) : null }
}
