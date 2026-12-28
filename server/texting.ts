import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, notInArray, or, sql, type SQL } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import {
  firstText,
  signedText,
  fromTwilioStatus,
  isBadNumber,
  LATEST_REMINDER,
  OPTED_OUT_CODE,
  remindersFor,
  TEXT_STEPS,
  toMobile,
  type Organization,
  type TextStatus,
} from '../shared/texting.ts'
import { bookedText, cancelledText, movedText, reminderText } from '../shared/appointmentTexts.ts'
import { sayWhen } from '../shared/time.ts'
import { after } from './after.ts'
import { pushAppointments } from './calendars.ts'
import { db, rowsOf } from './db.ts'
import { limit, type Limit } from './rate-limit.ts'
import { appointments, leaders, settings, textMessages, textOptOuts, textThreads, wards } from './schema.ts'
import { cancelText, canText, createText, hasKeys, isReal, readText } from './twilio.ts'
import { inWard, wardColumns, wardUrl, type Ward } from './ward.ts'

type Appointment = typeof appointments.$inferSelect
type WardId = Pick<Ward, 'id'>

/** The one member of a ward with this number. Two people sharing a number match neither. Someone in two wards' lists is a member of each. */
export const memberWith = (ward: WardId, mobile: string | null) =>
  sql<number | null>`(SELECT min(id) FROM members WHERE ward_id = ${ward.id}::int AND mobile = ${mobile}::text HAVING count(*) = 1)`

/** Ties a conversation with a number we didn't know to the member who now has it. */
export async function linkThread(ward: WardId, mobile: string | null) {
  if (!mobile) return
  await db
    .update(textThreads)
    .set({ memberId: memberWith(ward, mobile) })
    .where(inWard(textThreads, ward, eq(textThreads.mobile, mobile), isNull(textThreads.memberId)))
}

/** linkThread() for many numbers at once. */
export async function linkThreads(ward: WardId, mobiles: string[]) {
  if (mobiles.length === 0) return
  await db
    .update(textThreads)
    .set({
      memberId: sql`(SELECT min(id) FROM members WHERE members.ward_id = text_threads.ward_id AND members.mobile = text_threads.mobile HAVING count(*) = 1)`,
    })
    .where(inWard(textThreads, ward, inArray(textThreads.mobile, mobiles), isNull(textThreads.memberId)))
}

async function openThread(ward: WardId, mobile: string) {
  const [thread] = await db
    .insert(textThreads)
    .values({ wardId: ward.id, mobile, memberId: memberWith(ward, mobile) })
    .onConflictDoUpdate({
      target: [textThreads.wardId, textThreads.mobile],
      set: { memberId: sql`COALESCE(${textThreads.memberId}, excluded.member_id)` },
    })
    .returning({ id: textThreads.id })
  return thread.id
}

export async function isOptedOut(ward: WardId, mobile: string) {
  const rows = await db.select().from(textOptOuts).where(inWard(textOptOuts, ward, eq(textOptOuts.mobile, mobile)))
  return rows.length > 0
}

// Opt-outs

/** Twilio doesn't cancel scheduled texts when someone replies STOP, so we do. */
export async function optOut(ward: WardId, mobile: string) {
  await db.insert(textOptOuts).values({ wardId: ward.id, mobile }).onConflictDoNothing()
  const threads = db
    .select({ id: textThreads.id })
    .from(textThreads)
    .where(inWard(textThreads, ward, eq(textThreads.mobile, mobile)))
  await cancelScheduled(inArray(textMessages.threadId, threads))
}

export async function optBackIn(ward: WardId, mobile: string) {
  await db.delete(textOptOuts).where(inWard(textOptOuts, ward, eq(textOptOuts.mobile, mobile)))
}

// Statuses

const stepOf = sql.join(
  [
    sql`CASE ${textMessages.status}`,
    ...Object.entries(TEXT_STEPS).map(([status, step]) => sql.raw(`WHEN '${status}' THEN ${step}`)),
    sql`END`,
  ],
  sql` `,
)

type Update = { status: TextStatus | null; sid?: string | null; errorCode?: number | null }

/** Records what Twilio said about a text. Updates arrive out of order, so it never goes back a step. */
export async function moveForward(which: SQL | undefined, { status, sid = null, errorCode = null }: Update) {
  const later = status
    ? sql`(${stepOf} < ${sql.raw(String(TEXT_STEPS[status]))} OR (${textMessages.status} = 'unknown' AND ${status}::text = 'queued'))`
    : sql`false`
  const [row] = await db
    .update(textMessages)
    .set({
      twilioSid: sql`COALESCE(${textMessages.twilioSid}, ${sid}::text)`,
      status: sql`CASE WHEN ${later} THEN ${status}::text ELSE ${textMessages.status} END`,
      errorCode: sql`CASE WHEN ${later} THEN ${errorCode}::int ELSE ${textMessages.errorCode} END`,
    })
    .where(which)
    .returning({
      id: textMessages.id,
      status: textMessages.status,
      sid: textMessages.twilioSid,
      threadId: textMessages.threadId,
    })
  if (row && errorCode === OPTED_OUT_CODE) {
    const [thread] = await db.select().from(textThreads).where(eq(textThreads.id, row.threadId))
    if (thread) await optOut({ id: thread.wardId }, thread.mobile)
  }
  return row
}

const isText = (id: number) => eq(textMessages.id, id)

// Sending

/** Hands a saved text to Twilio and records what happened. */
async function deliver({ id, mobile, body, sendAt }: { id: number; mobile: string; body: string; sendAt: Date | null }) {
  if (!isReal(mobile)) {
    await moveForward(isText(id), { status: 'simulated' })
    return 'simulated'
  }
  const answer = await createText({ id, to: mobile, body, sendAt })
  if (!answer.ok) console.error(`Text ${id} not accepted: Twilio error ${answer.errorCode ?? 'unknown'}`)
  if (!answer.ok && !answer.refused) {
    // It may have gone out, so it's never sent again on its own. Twilio may already have told us more.
    await db
      .update(textMessages)
      .set({ status: 'unknown' })
      .where(and(isText(id), eq(textMessages.status, 'queued')))
    return 'unknown'
  }
  const row = await moveForward(isText(id), {
    status: answer.ok ? fromTwilioStatus(answer.status ?? '') : 'failed',
    sid: answer.sid,
    errorCode: answer.errorCode,
  })
  // The appointment was moved or cancelled while Twilio was answering.
  if (row?.status === 'cancelling' && row.sid) await confirmCancel({ id, sid: row.sid })
  return row?.status ?? 'unknown'
}

/** Texts that reached someone, or are on their way. */
const gotOne = and(
  eq(textMessages.direction, 'out'),
  notInArray(textMessages.status, ['failed', 'unknown', 'cancelling', 'cancelled']),
)

/** When a text went, or will go. */
const wentAt = sql`COALESCE(${textMessages.sendAt}, ${textMessages.createdAt})`

/** Numbers that have had a text from us, so their next one doesn't need an introduction. */
export async function textedNumbers(ward: WardId) {
  const rows = await db
    .selectDistinct({ mobile: textThreads.mobile })
    .from(textThreads)
    .innerJoin(textMessages, eq(textMessages.threadId, textThreads.id))
    .where(inWard(textThreads, ward, gotOne))
  return new Set(rows.map((r) => r.mobile))
}

/**
 * Adds who it's from, and how to stop if it's the first text they'd get from us. In a back-and-forth, only the
 * first of a leader's answers that day says who it's from, unless another group has texted in between.
 */
async function withIntro(ward: WardId, threadId: number, body: string, from: { organization: Organization | null; talking: boolean }) {
  const [[before], [last], [site]] = await Promise.all([
    db
      .select({ id: textMessages.id })
      .from(textMessages)
      .where(and(eq(textMessages.threadId, threadId), gotOne))
      .limit(1),
    db
      .select({ organization: textMessages.organization, recent: sql<boolean>`${wentAt} > now() - interval '1 day'` })
      .from(textMessages)
      .where(and(eq(textMessages.threadId, threadId), gotOne, sql`${wentAt} <= now()`))
      .orderBy(desc(wentAt), desc(textMessages.id))
      .limit(1),
    db.select({ wardName: settings.wardName }).from(settings).where(eq(settings.id, ward.id)),
  ])
  if (before && from.talking && last?.recent && last.organization === from.organization) return body
  return before ? signedText(from.organization, body) : firstText(site?.wardName ?? 'your ward', from.organization, body)
}

/**
 * Sends one text now. The caller checks that the person agreed. This refuses numbers that
 * replied STOP, or that aren't on the list while the real site is testing, whoever asks, and returns null for them. It also returns null if this person's
 * text for a list was already saved.
 */
export async function sendText({
  ward,
  mobile,
  body,
  talking = false,
  ...about
}: { ward: Ward; mobile: string; body: string; /** A leader typing in a conversation. */ talking?: boolean } & Pick<
  typeof textMessages.$inferInsert,
  'kind' | 'authorId' | 'appointmentId' | 'recipientId'
> & { organization: Organization | null }) {
  if (!canText(ward, mobile) || (await isOptedOut(ward, mobile))) return null
  const threadId = await openThread(ward, mobile)
  const text = await withIntro(ward, threadId, body, { organization: about.organization, talking })
  // Saved first, so a text that goes out always shows in the conversation.
  const [row] = await db
    .insert(textMessages)
    .values({ ...about, wardId: ward.id, threadId, direction: 'out', body: text, status: 'queued' })
    .onConflictDoNothing({ target: textMessages.recipientId })
    .returning({ id: textMessages.id })
  if (!row) return null
  return deliver({ id: row.id, mobile, body: text, sendAt: null })
}

// Scheduled texts

/** Asks Twilio to cancel. If it won't say yes, finds out whether the text already went. */
async function confirmCancel({ id, sid }: { id: number; sid: string }) {
  let answer = await cancelText(sid)
  if (!answer.ok) answer = await readText(sid)
  // Twilio has no such text, so nothing is coming.
  const gone = answer.refused && answer.errorCode === 20404
  await moveForward(isText(id), {
    status: gone ? 'cancelled' : answer.ok ? fromTwilioStatus(answer.status ?? '') : null,
    errorCode: gone ? null : answer.errorCode,
  })
}

/** Cancels texts that haven't gone out. They're marked first, so one that Twilio doesn't confirm is tried again daily. */
async function cancelScheduled(which: SQL | undefined) {
  const rows = await db
    .update(textMessages)
    .set({ status: sql`CASE WHEN ${textMessages.status} = 'simulated' THEN 'cancelled' ELSE 'cancelling' END` })
    .where(
      and(
        which,
        gt(textMessages.sendAt, new Date()),
        inArray(textMessages.status, ['queued', 'unknown', 'scheduled', 'cancelling', 'simulated']),
      ),
    )
    .returning({ id: textMessages.id, sid: textMessages.twilioSid, status: textMessages.status })
  await Promise.all(rows.map(({ id, sid, status }) => status === 'cancelling' && sid && confirmCancel({ id, sid })))
}

/** Tries again to cancel texts that Twilio hadn't confirmed. */
export async function retryCancels() {
  const rows = await db.select().from(textMessages).where(eq(textMessages.status, 'cancelling'))
  for (const { id, twilioSid, sendAt } of rows) {
    if (twilioSid) await confirmCancel({ id, sid: twilioSid })
    // Twilio never told us its id, and by now it went out or it didn't.
    else if (sendAt && sendAt < new Date()) await db.update(textMessages).set({ status: 'unknown' }).where(isText(id))
  }
  return rows.length
}

const withLeader = ({ leaderName }: Appointment) => (leaderName ? ` with ${leaderName}` : '')
const changeLink = (ward: Ward, { manageToken }: Appointment) =>
  manageToken ? wardUrl(ward, `/appt/change#${manageToken}`) : null

const wardAddress = async (ward: WardId) =>
  (await db.select({ address: settings.address }).from(settings).where(eq(settings.id, ward.id)))[0]?.address

/** Hands an appointment's reminders to Twilio, leaving out any it already has. Safe to run again. */
export async function scheduleReminders(id: number) {
  const [row] = await db
    .select({ appointment: appointments, organization: leaders.organization, ward: wardColumns })
    .from(appointments)
    .innerJoin(wards, eq(wards.id, appointments.wardId))
    .leftJoin(leaders, eq(leaders.id, appointments.leaderId))
    .where(eq(appointments.id, id))
  if (!row) return 0
  const { appointment, organization, ward } = row
  const { startsAt, status, textsOk, phone } = appointment
  const mobile = toMobile(phone)
  if (!startsAt || status !== 'booked' || !textsOk || !mobile || !canText(ward, mobile)) return 0
  const wanted = remindersFor(startsAt)
  if (wanted.length === 0 || (await isOptedOut(ward, mobile))) return 0

  const threadId = await openThread(ward, mobile)
  const had = await db
    .select()
    .from(textMessages)
    .where(and(eq(textMessages.appointmentId, id), isNotNull(textMessages.reminder)))
  const address = await wardAddress(ward)
  let scheduled = 0
  for (const { reminder, sendAt } of wanted) {
    // Trying a number that can't get texts would fail the same way every day.
    if (had.some((t) => t.reminder === reminder && t.status === 'failed' && isBadNumber(t.errorCode))) continue
    const body = await withIntro(
      ward,
      threadId,
      reminderText(reminder, { leaderName: appointment.leaderName, startsAt, address, changeLink: changeLink(ward, appointment) }),
      { organization, talking: false },
    )
    // Only if the appointment is still at this time. Someone may have moved it a moment ago,
    // and the index on reminders stops two of the same.
    const saved = await db.execute(sql`
      INSERT INTO text_messages (ward_id, thread_id, direction, body, kind, reminder, appointment_id, organization, status, send_at)
      SELECT ward_id, ${threadId}::int, 'out', ${body}::text, 'automatic', ${reminder}::text, id,
        (SELECT organization FROM leaders WHERE leaders.id = leader_id), 'queued', ${sendAt.toISOString()}::timestamptz
      FROM appointments
      WHERE id = ${id} AND status = 'booked' AND texts_ok AND starts_at = ${startsAt.toISOString()}::timestamptz
        AND leader_id IS NOT DISTINCT FROM ${appointment.leaderId}::int
      ON CONFLICT DO NOTHING RETURNING id
    `)
    const [row] = rowsOf<{ id: number }>(saved)
    if (!row) continue
    await deliver({ id: row.id, mobile, body, sendAt })
    scheduled++
  }
  return scheduled
}

/** Adds reminders that weren't in range when the appointment was booked, or that failed. */
export async function scheduleMissingReminders() {
  const now = new Date()
  const rows = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.status, 'booked'),
        eq(appointments.textsOk, true),
        gt(appointments.startsAt, now),
        // The day-before reminder comes into range a day later than its appointment.
        lt(appointments.startsAt, new Date(now.getTime() + LATEST_REMINDER + 24 * 60 * 60 * 1000)),
      ),
    )
    .orderBy(asc(appointments.startsAt))
  let scheduled = 0
  for (const { id } of rows) scheduled += await scheduleReminders(id)
  return scheduled
}

// Appointments

/** Anyone can type someone else's number into the booking form, so one number only gets so many. */
const TEXTS_PER_NUMBER: Limit = { max: 10, minutes: 24 * 60 }

async function underLimit(mobile: string) {
  try {
    await limit('texts', mobile, TEXTS_PER_NUMBER)
    return true
  } catch (err) {
    if (err instanceof HTTPException) return false
    throw err
  }
}

type Change = 'booked' | 'moved' | 'cancelled'

function wording(ward: Ward, change: Change, appointment: Appointment, startsAt: Date, address?: string) {
  const when = sayWhen(startsAt)
  const about = { leaderName: appointment.leaderName, startsAt, address, changeLink: changeLink(ward, appointment) }
  if (change === 'booked') {
    return {
      event: `Booked${withLeader(appointment)}, ${when}`,
      text: bookedText(about),
    }
  }
  if (change === 'moved') {
    return {
      event: `Moved to ${when}${withLeader(appointment)}`,
      text: movedText(about),
    }
  }
  return {
    event: `Cancelled: ${when}${withLeader(appointment)}`,
    text: cancelledText(startsAt, wardUrl(ward, '/appt')),
  }
}

/**
 * Updates the leader's calendar, texts the member, and sets their reminders. Call it after the change is saved.
 * It never throws, because the appointment stands whether or not the text goes. Returns whether one did.
 */
export async function appointmentChanged(
  id: number,
  change: Change,
  { notify = true, byLeader = false }: { notify?: boolean; byLeader?: boolean } = {},
) {
  try {
    const [row] = await db
      .select({ appointment: appointments, organization: leaders.organization, ward: wardColumns })
      .from(appointments)
      .innerJoin(wards, eq(wards.id, appointments.wardId))
      .leftJoin(leaders, eq(leaders.id, appointments.leaderId))
      .where(eq(appointments.id, id))
    if (!row) return false
    const { appointment, organization, ward } = row
    after('Updating calendars', () => pushAppointments({ wardId: ward.id }))
    if (!appointment.startsAt) return false
    // The old reminders go first, even if nothing else here works.
    if (change !== 'booked') await cancelScheduled(eq(textMessages.appointmentId, id))
    const mobile = toMobile(appointment.phone)
    if (!mobile) return false

    const { event, text } = wording(ward, change, appointment, appointment.startsAt, await wardAddress(ward))
    const mayText = appointment.textsOk && canText(ward, mobile) && !(await isOptedOut(ward, mobile))
    if (mayText) await openThread(ward, mobile)
    // The line shows only in a conversation that exists. Booking alone doesn't start one.
    await db.execute(sql`
      INSERT INTO text_messages (ward_id, thread_id, direction, body, kind, appointment_id, organization, status)
      SELECT ward_id, id, 'event', ${event}::text, 'automatic', ${id}::int, ${organization}::text, 'received'
      FROM text_threads WHERE ward_id = ${ward.id} AND mobile = ${mobile}
    `)
    if (!mayText) return false

    const allowed = byLeader || (await underLimit(mobile))
    if (!allowed && change === 'booked') {
      await db.update(appointments).set({ textsOk: false }).where(eq(appointments.id, id))
      return false
    }
    const status = notify && allowed ? await sendText({ ward, mobile, body: text, kind: 'automatic', appointmentId: id, organization }) : null
    if (change !== 'cancelled') await scheduleReminders(id)
    return status !== null && status !== 'failed' && status !== 'unknown'
  } catch (err) {
    console.error(`Texting about appointment ${id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
    return false
  }
}

/**
 * Before a member is deleted: their texts are deleted too, and we couldn't cancel one we'd forgotten.
 * Returns false if Twilio hasn't confirmed yet, so it's worth trying again.
 */
export async function stopTextsFor(memberId: number) {
  const threads = db.select({ id: textThreads.id }).from(textThreads).where(eq(textThreads.memberId, memberId))
  // Or the daily job would set their reminders again.
  const texted = db
    .select({ id: textMessages.appointmentId })
    .from(textMessages)
    .where(inArray(textMessages.threadId, threads))
  await db
    .update(appointments)
    .set({ textsOk: false })
    .where(or(eq(appointments.memberId, memberId), inArray(appointments.id, texted)))
  await cancelScheduled(inArray(textMessages.threadId, threads))
  const stuck = await db
    .select({ id: textMessages.id })
    .from(textMessages)
    .where(
      and(
        inArray(textMessages.threadId, threads),
        eq(textMessages.status, 'cancelling'),
        // Without Twilio's id we can never cancel it, so don't keep someone from being deleted.
        isNotNull(textMessages.twilioSid),
        gt(textMessages.sendAt, new Date()),
      ),
    )
  return stuck.length === 0 || !hasKeys()
}

/** Which of these appointments have a reminder that Twilio hasn't agreed to cancel. */
export async function stuckReminders(ward: WardId) {
  const rows = await db
    .select({ appointmentId: textMessages.appointmentId })
    .from(textMessages)
    .where(inWard(textMessages, ward, eq(textMessages.status, 'cancelling'), gt(textMessages.sendAt, new Date())))
  return new Set(rows.map((r) => r.appointmentId))
}

/** A text saved but never answered for, because the server stopped partway. */
export async function giveUpOnQueued() {
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000)
  const rows = await db
    .update(textMessages)
    .set({ status: 'unknown' })
    .where(
      and(
        eq(textMessages.status, 'queued'),
        isNull(textMessages.twilioSid),
        lt(textMessages.createdAt, hourAgo),
      ),
    )
    .returning({ id: textMessages.id })
  return rows.length
}
