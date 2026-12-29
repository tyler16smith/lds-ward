import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, notInArray, or, sql, type SQL } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { HTTPException } from 'hono/http-exception'
import {
  isBadNumber,
  numberFor,
  OPTED_OUT,
  remindersFor,
  STOP_LINE,
  STOP_LINE_DAYS,
  TEXT_STEPS,
  toMobile,
  wholeText,
  type NumberGroup,
  type Organization,
  type TextCategory,
  type TextStatus,
} from '../shared/texting.ts'
import { bookedText, cancelledText, movedText, reminderText } from '../shared/appointmentTexts.ts'
import { canSendList, firstName } from '../shared/outreach.ts'
import { sayWhen } from '../shared/time.ts'
import { after } from './after.ts'
import { pushAppointments } from './calendars.ts'
import { db, rowsOf } from './db.ts'
import { stage } from './host.ts'
import { shortLink } from './links.ts'
import { notPaused, whyHeld, whyPaused } from './pauses.ts'
import { limit, type Limit } from './rate-limit.ts'
import { appointments, leaders, members, portalUsers, textMessages, textStops, textThreads, wards } from './schema.ts'
import { wardsOf, whyNotSignedUp } from './signups.ts'
import { canText, isReal, sendSms } from './sms.ts'
import { inWard, smsNameOf, wardColumns, type Ward } from './ward.ts'
import { mayGo } from './writing.ts'

type Appointment = typeof appointments.$inferSelect
type WardId = Pick<Ward, 'id'>

/** The one member of a ward with this number. Two people sharing a number match neither. Someone in two wards' lists is a member of each. */
export const memberWith = (ward: WardId, mobile: string | null) =>
  sql<number | null>`(SELECT min(id) FROM members WHERE ward_id = ${ward.id}::int AND mobile = ${mobile}::text HAVING count(*) = 1)`

/**
 * Ties conversations with numbers we didn't know to the members who now have them. If two members now share one,
 * it belongs to neither, because we can't tell who is texting.
 */
export async function linkThreads(ward: WardId, mobiles: (string | null)[]) {
  const known = mobiles.filter((mobile) => mobile !== null)
  if (known.length === 0) return
  const having = sql`FROM members WHERE members.ward_id = text_threads.ward_id AND members.mobile = text_threads.mobile`
  await db
    .update(textThreads)
    .set({ memberId: sql`(SELECT min(id) ${having} HAVING count(*) = 1)` })
    .where(
      inWard(
        textThreads,
        ward,
        inArray(textThreads.mobile, known),
        or(isNull(textThreads.memberId), sql`(SELECT count(*) ${having}) > 1`),
      ),
    )
}

/** What to call each of these numbers when several members share it, like "Sam or Alex". */
export async function sharedNames(ward: WardId, mobiles: string[]) {
  const shared = new Map<string, string>()
  if (mobiles.length === 0) return shared
  const rows = await db
    .select({ name: members.name, mobile: members.mobile })
    .from(members)
    .where(inWard(members, ward, inArray(members.mobile, mobiles)))
    .orderBy(asc(members.id))
  for (const mobile of new Set(mobiles)) {
    const names = rows.filter((m) => m.mobile === mobile).map((m) => m.name)
    const firsts = names.map(firstName)
    if (names.length > 1) shared.set(mobile, (new Set(firsts).size === names.length ? firsts : names).join(' or '))
  }
  return shared
}

/** One conversation for each of our numbers, so each group sees only its own. */
async function openThread(ward: WardId, mobile: string, numberGroup: NumberGroup) {
  const [thread] = await db
    .insert(textThreads)
    .values({ wardId: ward.id, mobile, numberGroup, memberId: memberWith(ward, mobile) })
    .onConflictDoUpdate({
      target: [textThreads.wardId, textThreads.numberGroup, textThreads.mobile],
      set: { memberId: sql`COALESCE(${textThreads.memberId}, excluded.member_id)` },
    })
    .returning({ id: textThreads.id })
  return thread.id
}

/**
 * Whether someone replied STOP to every one of these numbers. It names the table of `mobile` itself, because Drizzle
 * leaves that out when a query has one table, and then one person's STOP would count for everyone.
 */
export const stoppedAll = (groups: NumberGroup[], mobile: PgColumn) =>
  sql<boolean>`(SELECT count(*) = ${groups.length}::int FROM text_stops s
    WHERE s.stopped AND s.mobile = ${mobile.table}.${sql.identifier(mobile.name)} AND s."group" IN (${sql.join(groups.map((g) => sql`${g}`), sql`, `)}))`

export async function isOptedOut(group: NumberGroup, mobile: string) {
  const rows = await db
    .select({ group: textStops.group })
    .from(textStops)
    .where(and(eq(textStops.group, group), eq(textStops.mobile, mobile), eq(textStops.stopped, true)))
  return rows.length > 0
}

/** Which of our numbers a phone replied STOP to. */
export async function stoppedGroups(mobile: string) {
  const rows = await db
    .select({ group: textStops.group })
    .from(textStops)
    .where(and(eq(textStops.mobile, mobile), eq(textStops.stopped, true)))
  return rows.map((r) => r.group)
}

/** Everyone in a ward's conversations who replied STOP, as "group number". */
export async function stoppedNumbers(ward: WardId) {
  const rows = await db
    .select({ group: textStops.group, mobile: textStops.mobile })
    .from(textStops)
    .innerJoin(textThreads, eq(textThreads.mobile, textStops.mobile))
    .where(inWard(textThreads, ward, eq(textStops.stopped, true)))
  return new Set(rows.map(({ group, mobile }) => `${group} ${mobile}`))
}

// Opt-outs

/** Saves STOP or START to one number. They can arrive late or twice, so an older one never undoes a newer one. */
export async function setOptOut(group: NumberGroup, mobile: string, stopped: boolean, at: Date) {
  await db
    .insert(textStops)
    .values({ group, mobile, stopped, at })
    .onConflictDoUpdate({
      target: [textStops.group, textStops.mobile],
      set: { stopped, at },
      setWhere: lte(textStops.at, at),
    })
  if (!(await isOptedOut(group, mobile))) return
  // Every ward's, because they share the number.
  const threads = db.select({ id: textThreads.id }).from(textThreads).where(eq(textThreads.mobile, mobile))
  await cancelWaiting(and(inArray(textMessages.threadId, threads), eq(textMessages.numberGroup, group)))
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

type Update = { status: TextStatus; providerId?: string | null; error?: string | null }

/** Records what Bird said about a text. Updates arrive out of order, so it never goes back a step. */
export async function moveForward(which: SQL | undefined, { status, providerId = null, error = null }: Update, at = new Date()) {
  const later = sql`(${stepOf} < ${sql.raw(String(TEXT_STEPS[status]))} OR (${textMessages.status} = 'unknown' AND ${status}::text = 'queued'))`
  const [row] = await db
    .update(textMessages)
    .set({
      providerId: sql`COALESCE(${textMessages.providerId}, ${providerId}::text)`,
      status: sql`CASE WHEN ${later} THEN ${status}::text ELSE ${textMessages.status} END`,
      error: sql`CASE WHEN ${later} THEN ${error}::text ELSE ${textMessages.error} END`,
    })
    .where(which)
    .returning({ status: textMessages.status, threadId: textMessages.threadId, group: textMessages.numberGroup })
  if (row?.group && error === OPTED_OUT) {
    const [thread] = await db.select().from(textThreads).where(eq(textThreads.id, row.threadId))
    if (thread) await setOptOut(row.group, thread.mobile, true, at)
  }
  return row
}

const isText = (id: number) => eq(textMessages.id, id)

// Sending

/** Which text this is, in what Bird sends back. The test copy can use the same Bird account, so it says which site too. */
const nameOf = (id: number) => `${stage()}-${id}`
/** Our id from that name, or null if it's another site's. */
export const textNamed = (name: unknown) => {
  const [site, id] = typeof name === 'string' ? name.split('-') : []
  return site === stage() && /^\d{1,9}$/.test(id ?? '') ? Number(id) : null
}

/** After this many times that Bird was too busy, we give up. */
const MOST_TRIES = 5

type Saved = { id: number; tries: number; ward: Pick<Ward, 'id'>; group: NumberGroup; mobile: string; body: string }

/** Lets a text that was claimed wait again, because it was just paused. It goes when that ends. */
const putBack = (id: number) =>
  db
    .update(textMessages)
    .set({ status: 'waiting', claimedAt: null, sendAt: sql`COALESCE(${textMessages.sendAt}, now())` })
    .where(and(isText(id), eq(textMessages.status, 'queued'), isNull(textMessages.providerId)))

/** Hands a saved text to Bird and records what happened. It has to be claimed first: its status is "queued". */
async function deliver({ id, tries, ward, group, mobile, body }: Saved): Promise<TextStatus> {
  if (!isReal(mobile)) {
    await moveForward(isText(id), { status: 'simulated' })
    return 'simulated'
  }
  const sent = await sendSms({ ward, group, to: mobile, body, key: `${nameOf(id)}-${tries}`, about: nameOf(id) })
  if (sent.answer === 'accepted') {
    return (await moveForward(isText(id), { status: 'queued', providerId: sent.id }))?.status ?? 'unknown'
  }
  // Paused a moment ago. It waits, like the others.
  if (sent.answer === 'refused' && sent.error === 'paused') {
    await putBack(id)
    return 'waiting'
  }
  console.error(`Text ${id} not accepted: ${sent.answer === 'refused' ? sent.error : sent.answer}`)
  if (sent.answer === 'refused' || (sent.answer === 'later' && tries + 1 >= MOST_TRIES)) {
    return (await moveForward(isText(id), { status: 'failed', error: sent.answer === 'refused' ? sent.error : 'busy' }))?.status ?? 'unknown'
  }
  // If we can't tell, it's never sent again on its own. Bird's webhook may already have told us more.
  const [row] = await db
    .update(textMessages)
    .set(
      sent.answer === 'later'
        ? { status: 'waiting', tries: tries + 1, claimedAt: null, sendAt: new Date(Date.now() + sent.seconds * 1000) }
        : { status: 'unknown' },
    )
    .where(and(isText(id), eq(textMessages.status, 'queued'), isNull(textMessages.providerId)))
    .returning({ status: textMessages.status })
  return row?.status ?? 'queued'
}

/** Texts that reached someone, or are on their way. */
const gotOne = and(eq(textMessages.direction, 'out'), notInArray(textMessages.status, ['failed', 'unknown', 'cancelled']))

/** When a text went, or will go. */
const wentAt = sql`COALESCE(${textMessages.sendAt}, ${textMessages.createdAt})`

/** Whether a text said how to stop, less than a month before another one goes. */
const saidStop = (before: Date) =>
  sql`${textMessages.body} LIKE ${`%${STOP_LINE}%`} AND ${wentAt} > ${before.toISOString()}::timestamptz - make_interval(days => ${STOP_LINE_DAYS}::int) AND ${wentAt} <= ${before.toISOString()}::timestamptz`

/** Which of our numbers have texted each phone in a ward, and which said how to stop lately. */
export async function textedNumbers(ward: WardId) {
  const rows = await db
    .select({
      mobile: textThreads.mobile,
      group: textThreads.numberGroup,
      toldStop: sql<boolean>`bool_or(${saidStop(new Date())})`,
    })
    .from(textThreads)
    .innerJoin(textMessages, eq(textMessages.threadId, textThreads.id))
    .where(inWard(textThreads, ward, gotOne))
    .groupBy(textThreads.mobile, textThreads.numberGroup)
  const found = new Map<string, { texted: NumberGroup[]; toldStop: NumberGroup[] }>()
  for (const { mobile, group, toldStop } of rows) {
    const one = found.get(mobile) ?? { texted: [], toldStop: [] }
    one.texted.push(group)
    if (toldStop) one.toldStop.push(group)
    found.set(mobile, one)
  }
  return found
}

/**
 * Adds who it's from, and how to save the number and stop when it's time to. In a back-and-forth, a leader's words
 * go alone, unless the person is in more than one ward. `at` is when it will go.
 */
async function wholeFor(
  ward: Ward,
  { threadId, mobile, body, group, author = null, talking = false, at = new Date() }: {
    threadId: number
    mobile: string
    body: string
    group: NumberGroup
    author?: string | null
    talking?: boolean
    at?: Date
  },
) {
  const [[past], theirs] = await Promise.all([
    db
      .select({
        texted: sql<boolean>`COALESCE(bool_or(${gotOne}), false)`,
        toldStop: sql<boolean>`COALESCE(bool_or(${gotOne} AND ${saidStop(at)}), false)`,
        active: sql<boolean>`COALESCE(bool_or((${gotOne} OR ${textMessages.direction} = 'in') AND ${wentAt} BETWEEN now() - interval '1 day' AND now()), false)`,
      })
      .from(textMessages)
      .where(inWard(textMessages, ward, eq(textMessages.threadId, threadId))),
    talking ? wardsOf(mobile) : [],
  ])
  return wholeText(body, {
    ...{ smsName: smsNameOf(ward), group, author },
    first: !past.texted,
    toldStop: past.toldStop,
    talking: talking && past.active,
    severalWards: theirs.length > 1,
  })
}

/** The name a leader's own words are signed with. Not for someone who has been released. */
export async function authorName(ward: WardId, id: number | null | undefined) {
  if (!id) return null
  const [user] = await db
    .select({ name: portalUsers.name })
    .from(portalUsers)
    .where(inWard(portalUsers, ward, eq(portalUsers.id, id), isNull(portalUsers.releasedAt)))
  return user?.name ?? null
}

/** Why a text can't go to someone right now, whoever is asking, or null if it can. */
export async function whyNotNow(ward: Ward, mobile: string, group: NumberGroup, category: TextCategory | null) {
  if (!canText(ward, mobile)) return 'stopped' as const
  if (await isOptedOut(group, mobile)) return 'opted_out' as const
  return whyNotSignedUp(ward, mobile, group, category)
}

/**
 * Sends one text now. Returns null if it can't: they haven't signed up, turned these off or replied STOP, the ward
 * can't text, it's paused, a leader sent too many today, leaders can't write their own words right now, or this
 * person's text for a list was already saved.
 */
export async function sendText({
  ward,
  mobile,
  body,
  talking = false,
  asWritten = false,
  group,
  ...about
}: {
  ward: Ward
  mobile: string
  body: string
  /** A leader typing in a conversation. */
  talking?: boolean
  /** Already says who it's from and how to stop. */
  asWritten?: boolean
  /** The number it goes from, if it isn't the organization's usual one. */
  group?: NumberGroup
} & Pick<
  typeof textMessages.$inferInsert,
  'kind' | 'authorId' | 'appointmentId' | 'recipientId' | 'template' | 'templateVersion' | 'edited'
> & {
  organization: Organization | null
  /** What it's about. Null goes to everyone who signed up, like an answer to someone who texted us. */
  category: TextCategory | null
}) {
  const from = group ?? numberFor(about.organization)
  if (!mayGo(about) || (await whyNotNow(ward, mobile, from, about.category))) return null
  const sending = { ward, group: from, leaders: [about.authorId] }
  if (await (about.kind === 'automatic' ? whyPaused(sending) : whyHeld(sending, about.authorId))) return null
  const threadId = await openThread(ward, mobile, from)
  // Only a leader's own words are signed.
  const author = about.kind === 'automatic' || about.edited === false ? null : await authorName(ward, about.authorId)
  const text = asWritten ? body : await wholeFor(ward, { threadId, mobile, body, group: from, author, talking })
  // Saved first, so a text that goes out always shows in the conversation.
  const [row] = await db
    .insert(textMessages)
    .values({ ...about, wardId: ward.id, threadId, direction: 'out', body: text, numberGroup: from, status: 'queued', claimedAt: new Date() })
    .onConflictDoNothing({ target: textMessages.recipientId })
    .returning({ id: textMessages.id })
  if (!row) return null
  return deliver({ id: row.id, tries: 0, ward, group: from, mobile, body: text })
}

// Texts that wait

/** Cancels texts that haven't gone out. */
const cancelWaiting = (which: SQL | undefined) =>
  db.update(textMessages).set({ status: 'cancelled' }).where(and(which, eq(textMessages.status, 'waiting')))

const BATCH = 20

/** Takes the next texts that are due in one statement, so two runs never take the same ones. */
async function claimDue() {
  const result = await db.execute(sql`
    UPDATE text_messages SET status = 'queued', claimed_at = now()
    WHERE id IN (
      SELECT id FROM text_messages WHERE status = 'waiting' AND send_at <= ${new Date().toISOString()}::timestamptz
        AND ${notPaused} ${canSendList() ? sql`` : sql`AND kind <> 'list'`}
      ORDER BY send_at, id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `)
  return rowsOf<{ id: number }>(result).map((r) => r.id)
}

const MINUTE = 60 * 1000
/** How late a text can go out and still make sense. */
const LATEST = { hour: 40 * MINUTE, day: 12 * 60 * MINUTE, other: 24 * 60 * MINUTE }

/** Sends one that was just claimed, unless something changed while it waited. */
async function sendClaimed(id: number) {
  // Any ward's, because no leader is asking. It goes out as its own ward.
  const [row] = await db
    .select({ text: textMessages, mobile: textThreads.mobile, ward: wardColumns, appointment: appointments })
    .from(textMessages)
    .innerJoin(textThreads, eq(textThreads.id, textMessages.threadId))
    .innerJoin(wards, eq(wards.id, textMessages.wardId))
    .leftJoin(appointments, eq(appointments.id, textMessages.appointmentId))
    .where(isText(id))
  if (!row) return false
  const { text, mobile, ward, appointment } = row
  const { reminder, sendAt, body, tries } = text
  const group = text.numberGroup ?? numberFor(text.organization)
  const late = sendAt !== null && Date.now() - sendAt.getTime() > LATEST[reminder ?? 'other']
  const pointless = reminder !== null && (!appointment?.startsAt || appointment.status !== 'booked' || !appointment.textsOk || appointment.startsAt <= new Date())
  if (await whyPaused({ ward, group, leaders: [text.authorId] })) {
    await putBack(id)
    return false
  }
  const why = mayGo(text) ? await whyNotNow(ward, mobile, group, text.category) : 'stopped'
  const stop = why === 'opted_out' ? OPTED_OUT : (why ?? (late || pointless ? 'too_late' : null))
  if (stop) {
    // A reminder that never went isn't worth showing. Anything else was meant to be read, so a leader sees that it wasn't.
    await moveForward(isText(id), reminder ? { status: 'cancelled' } : { status: 'failed', error: stop })
    return false
  }
  return (await deliver({ id, tries, ward, group, mobile, body })) !== 'waiting'
}

/** Sends every text that's due. Safe to run twice at once. */
export async function sendDueTexts(stopAt: number) {
  let sent = 0
  while (Date.now() < stopAt) {
    const ids = await claimDue()
    if (ids.length === 0) break
    for (const id of ids) {
      try {
        if (await sendClaimed(id)) sent++
      } catch (err) {
        // It stays claimed, and giveUpOnQueued() marks it later. It may have gone out.
        console.error(`Text ${id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
      }
    }
  }
  return sent
}

const withLeader = ({ leaderName }: Appointment) => (leaderName ? ` with ${leaderName}` : '')
/** Where a text about an appointment leads: the private page to see, move or cancel it. */
const detailsLink = (ward: Ward, { manageToken, startsAt }: Appointment) =>
  manageToken && startsAt
    ? shortLink(ward, `/appt/change#${manageToken}`, new Date(startsAt.getTime() + 7 * 24 * 60 * MINUTE))
    : shortLink(ward, '/appt')

/** Saves an appointment's reminders to send later, leaving out any it already has. Safe to run again. */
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
  if (!startsAt || status !== 'booked' || !textsOk || !mobile) return 0
  const wanted = remindersFor(startsAt)
  const group = numberFor(organization)
  if (wanted.length === 0 || (await whyNotNow(ward, mobile, group, 'appointments'))) return 0

  const threadId = await openThread(ward, mobile, group)
  const had = await db
    .select()
    .from(textMessages)
    .where(and(eq(textMessages.appointmentId, id), isNotNull(textMessages.reminder)))
  const { body: words, used } = reminderText(startsAt, await detailsLink(ward, appointment))
  let scheduled = 0
  for (const { reminder, sendAt } of wanted) {
    // Trying a number that can't get texts would fail the same way every day.
    if (had.some((t) => t.reminder === reminder && t.status === 'failed' && isBadNumber(t.error))) continue
    const body = await wholeFor(ward, { threadId, mobile, body: words, group, at: sendAt })
    // Only if the appointment is still at this time. Someone may have moved it a moment ago,
    // and the index on reminders stops two of the same.
    const saved = await db.execute(sql`
      INSERT INTO text_messages (ward_id, thread_id, direction, body, kind, category, reminder, appointment_id, organization, number_group, status, send_at, template, template_version, edited)
      SELECT ward_id, ${threadId}::int, 'out', ${body}::text, 'automatic', 'appointments', ${reminder}::text, id,
        (SELECT organization FROM leaders WHERE leaders.id = leader_id), ${group}::text, 'waiting', ${sendAt.toISOString()}::timestamptz,
        ${used.template}::text, ${used.templateVersion}::int, false
      FROM appointments
      WHERE id = ${id} AND status = 'booked' AND texts_ok AND starts_at = ${startsAt.toISOString()}::timestamptz
        AND leader_id IS NOT DISTINCT FROM ${appointment.leaderId}::int
      ON CONFLICT DO NOTHING RETURNING id
    `)
    scheduled += rowsOf(saved).length
  }
  return scheduled
}

/** Adds reminders that are missing, because one failed, or texting was off or they hadn't signed up when they booked. */
export async function scheduleMissingReminders() {
  const rows = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.status, 'booked'),
        eq(appointments.textsOk, true),
        gt(appointments.startsAt, new Date()),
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

/** The line a leader sees in the conversation. */
function lineFor(change: Change, appointment: Appointment, startsAt: Date) {
  const when = sayWhen(startsAt)
  if (change === 'booked') return `Booked${withLeader(appointment)}, ${when}`
  return change === 'moved' ? `Moved to ${when}${withLeader(appointment)}` : `Cancelled: ${when}${withLeader(appointment)}`
}

async function wordsFor(ward: Ward, change: Change, appointment: Appointment, startsAt: Date) {
  if (change === 'cancelled') return cancelledText(startsAt, await shortLink(ward, '/appt'))
  return (change === 'booked' ? bookedText : movedText)(startsAt, await detailsLink(ward, appointment))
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
    if (change !== 'booked') await cancelWaiting(eq(textMessages.appointmentId, id))
    const mobile = toMobile(appointment.phone)
    if (!mobile) return false

    const event = lineFor(change, appointment, appointment.startsAt)
    const group = numberFor(organization)
    const mayText = appointment.textsOk && !(await whyNotNow(ward, mobile, group, 'appointments'))
    if (mayText) await openThread(ward, mobile, group)
    // The line shows only in a conversation that exists. Booking alone doesn't start one.
    await db.execute(sql`
      INSERT INTO text_messages (ward_id, thread_id, direction, body, kind, appointment_id, organization, status)
      SELECT ward_id, id, 'event', ${event}::text, 'automatic', ${id}::int, ${organization}::text, 'received'
      FROM text_threads WHERE ward_id = ${ward.id} AND number_group = ${group} AND mobile = ${mobile}
    `)
    if (!mayText) return false

    const allowed = byLeader || (await underLimit(mobile))
    if (!allowed && change === 'booked') {
      await db.update(appointments).set({ textsOk: false }).where(eq(appointments.id, id))
      return false
    }
    let status: TextStatus | null = null
    if (notify && allowed) {
      const { body, used } = await wordsFor(ward, change, appointment, appointment.startsAt)
      status = await sendText({ ward, mobile, body, ...used, kind: 'automatic', category: 'appointments', appointmentId: id, organization })
    }
    if (change !== 'cancelled') await scheduleReminders(id)
    return status !== null && status !== 'failed' && status !== 'unknown'
  } catch (err) {
    console.error(`Texting about appointment ${id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
    return false
  }
}

/** Before a member is deleted: their texts are deleted too, and the daily job would set their reminders again. */
export async function stopTextsFor(memberId: number) {
  const threads = db.select({ id: textThreads.id }).from(textThreads).where(eq(textThreads.memberId, memberId))
  const texted = db
    .select({ id: textMessages.appointmentId })
    .from(textMessages)
    .where(inArray(textMessages.threadId, threads))
  await db
    .update(appointments)
    .set({ textsOk: false })
    .where(or(eq(appointments.memberId, memberId), inArray(appointments.id, texted)))
  await cancelWaiting(inArray(textMessages.threadId, threads))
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
        isNull(textMessages.providerId),
        lt(sql`COALESCE(${textMessages.claimedAt}, ${textMessages.createdAt})`, sql`${hourAgo.toISOString()}::timestamptz`),
      ),
    )
    .returning({ id: textMessages.id })
  return rows.length
}
