import { and, asc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm'
import { fillIn, hasBooked, hasLink, INVITE_DAYS, sameName, senderOf, type Outcome, type Person } from '../shared/outreach.ts'
import { isBadNumber, numbersOf, toMobile, whyNoText, type NumberGroup, type TextCategory, type TextStatus } from '../shared/texting.ts'
import type { Recipient } from '../shared/contract.ts'
import { db, rowsOf } from './db.ts'
import { whyHeld } from './pauses.ts'
import { ownAppointments, type Presidency } from './presidency.ts'
import {
  appointments,
  appointmentTypes,
  heGroupMembers,
  heGroups,
  members,
  outreach,
  outreachRecipients,
  textMessages,
} from './schema.ts'
import { daysFromNow, shortLink } from './links.ts'
import { isSignedUp, signupsIn } from './signups.ts'
import { sendText, stoppedAll, textedNumbers, whyNotNow } from './texting.ts'
import { inviteToken } from './tokens.ts'
import { whyNotInTest } from './sms.ts'
import { inWard, type Ward } from './ward.ts'

type WardId = Pick<Ward, 'id'>

/**
 * Everyone in a ward's directory, with whether one of these numbers can text them. The bishopric has two,
 * and someone who stopped only one can still be chosen. The number is checked again as each text goes.
 */
export const membersToText = (ward: WardId, groups: NumberGroup[]) =>
  db
    .select({
      id: members.id,
      name: members.name,
      gender: members.gender,
      organization: members.organization,
      phone: members.phone,
      mobile: members.mobile,
      agreed: isSignedUp(ward, members.mobile),
      optedOut: stoppedAll(groups, members.mobile),
    })
    .from(members)
    .where(inWard(members, ward))
    .orderBy(asc(members.name), asc(members.id))

/**
 * Each member's appointments. Old bookings aren't tied to a member, so those go by phone number.
 * Pass everyone, even for a presidency, or we can't tell when two people share one. A presidency
 * learns only about appointments with its own leaders, never that someone is meeting the bishop.
 */
export async function bookingsByMember(
  ward: WardId,
  people: { id: number; name: string; mobile: string | null }[],
  presidency: Presidency,
) {
  const rows = await db
    .select({
      memberId: appointments.memberId,
      name: appointments.name,
      phone: appointments.phone,
      typeId: appointments.typeId,
      at: sql<Date>`COALESCE(${appointments.startsAt}, ${appointments.createdAt})`.mapWith(appointments.createdAt),
    })
    .from(appointments)
    .where(and(eq(appointments.status, 'booked'), isNotNull(appointments.typeId), ownAppointments(ward, presidency)))
  const byMobile = new Map<string | null, typeof people>()
  for (const p of people) byMobile.set(p.mobile, [...(byMobile.get(p.mobile) ?? []), p])
  const booked = new Map<number, Person['booked']>()
  for (const { memberId, name, phone, typeId, at } of rows) {
    const mobile = toMobile(phone)
    const sharing = (mobile && byMobile.get(mobile)) || []
    // When people share a number, only the name says who booked.
    const id = memberId ?? (sharing.length === 1 ? sharing[0] : sharing.find((p) => sameName(p.name, name)))?.id
    if (id === undefined || typeId === null) continue
    booked.set(id, [...(booked.get(id) ?? []), { typeId, at }])
  }
  return booked
}

const offFor = (signup?: { offGroups: NumberGroup[]; offCategories: TextCategory[] }) => ({
  offGroups: signup?.offGroups ?? [],
  offCategories: signup?.offCategories ?? [],
})

/** Everyone a leader can choose from, and the groups they're in. A presidency gets only its own members. */
export async function directoryOf(ward: Ward, presidency: Presidency, numbers = numbersOf(presidency)) {
  const [everyone, signups, texted, groups, inGroups] = await Promise.all([
    membersToText(ward, numbers),
    signupsIn(ward),
    textedNumbers(ward),
    db.select().from(heGroups).where(inWard(heGroups, ward)).orderBy(asc(heGroups.name)),
    db.select().from(heGroupMembers).where(inWard(heGroupMembers, ward)).orderBy(asc(heGroupMembers.name)),
  ])
  const booked = await bookingsByMember(ward, everyone, presidency)
  const isOwn = (m: { organization: Presidency }) => !presidency || m.organization === presidency
  return {
    people: everyone.filter(isOwn).map(
      (row): Person => ({
        id: row.id,
        name: row.name,
        gender: row.gender,
        organization: row.organization,
        blocked: whyNoText(row) ?? whyNotInTest(ward, row.mobile),
        ...offFor(row.mobile === null ? undefined : signups.get(row.mobile)),
        ...((row.mobile !== null && texted.get(row.mobile)) || { texted: [], toldStop: [] }),
        booked: booked.get(row.id) ?? [],
      }),
    ),
    // Groups hold typed names. Two members with the same name match neither, so nobody is texted by mistake.
    groups: groups.map(({ id, name, semester }) => {
      const matches = inGroups
        .filter((g) => g.groupId === id)
        .map((g) => ({ typed: g.name, found: everyone.filter((m) => sameName(m.name, g.name)) }))
      return {
        id,
        // Groups in different semesters often share a name.
        name: `${name}, ${semester}`,
        memberIds: matches.flatMap(({ found }) => (found.length === 1 && isOwn(found[0]) ? [found[0].id] : [])),
        unmatched: matches.flatMap(({ typed, found }) => (found.length === 1 ? [] : [typed])),
      }
    }),
  }
}

/**
 * These members, each with a new secret for their link, as `m` and `c` in a query. Leaves out anyone
 * from another ward, or who isn't the presidency's.
 */
export function chosenMembers(ward: WardId, presidency: Presidency, memberIds: number[]) {
  const chosen = [...new Set(memberIds)].map((id) => ({ id, token: inviteToken() }))
  return sql`(members m JOIN jsonb_to_recordset(${JSON.stringify(chosen)}::text::jsonb) AS c(id int, token text)
    ON c.id = m.id AND m.ward_id = ${ward.id}::int AND (${presidency}::text IS NULL OR m.organization = ${presidency}::text))`
}

/** The member a booking link belongs to, if it still works. */
export async function invited(ward: WardId, token: string) {
  const since = new Date(Date.now() - INVITE_DAYS * 24 * 60 * 60 * 1000)
  const [row] = await db
    .select({ list: outreach, member: members, type: appointmentTypes })
    .from(outreachRecipients)
    .innerJoin(outreach, eq(outreach.id, outreachRecipients.outreachId))
    .innerJoin(members, eq(members.id, outreachRecipients.memberId))
    .innerJoin(appointmentTypes, eq(appointmentTypes.id, outreach.typeId))
    .where(inWard(outreachRecipients, ward, eq(outreachRecipients.token, token), gte(outreach.createdAt, since), eq(outreach.linksOff, false)))
  // A booking needs a phone number, and this one has to come from their record.
  if (!row?.member.phone) return null
  const [already] = await db
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      inWard(
        appointments,
        ward,
        eq(appointments.memberId, row.member.id),
        eq(appointments.typeId, row.type.id),
        eq(appointments.status, 'booked'),
        gte(appointments.startsAt, row.list.createdAt),
      ),
    )
    .limit(1)
  return { ...row, phone: row.member.phone, booked: already !== undefined }
}

// Sending

const BATCH = 20
/** How many go to Bird at once. */
const TOGETHER = 5

/** Longer than a batch can run, so nobody takes over people that a slow one is still working on. */
const abandoned = sql`(
  ${outreachRecipients.status} = 'sending' AND ${outreachRecipients.claimedAt} < now() - interval '15 minutes'
  AND NOT EXISTS (SELECT 1 FROM text_messages t WHERE t.recipient_id = ${outreachRecipients.id})
)`
/** Hasn't been texted, and no batch is about to. */
export const isWaiting = sql`(${outreachRecipients.status} = 'queued' OR ${abandoned})`

export const waitingCounts = (ward: WardId) =>
  db
    .select({
      outreachId: outreachRecipients.outreachId,
      people: sql<number>`count(*)::int`,
      waiting: sql<number>`(count(*) FILTER (WHERE ${isWaiting}))::int`,
    })
    .from(outreachRecipients)
    .where(inWard(outreachRecipients, ward))
    .groupBy(outreachRecipients.outreachId)

/** Takes the next people in one statement, so two open tabs never take the same ones. */
async function claim(ward: WardId, listId: number) {
  const result = await db.execute(sql`
    UPDATE outreach_recipients SET status = 'sending', claimed_at = now()
    WHERE id IN (
      SELECT ${outreachRecipients.id} FROM outreach_recipients
      WHERE ${outreachRecipients.wardId} = ${ward.id} AND ${outreachRecipients.outreachId} = ${listId} AND ${isWaiting}
      ORDER BY ${outreachRecipients.id} LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `)
  return rowsOf<{ id: number }>(result).map((r) => r.id)
}

const setRecipients = (ids: number[], values: Partial<typeof outreachRecipients.$inferInsert>) =>
  db.update(outreachRecipients).set(values).where(inArray(outreachRecipients.id, ids))

type List = Pick<typeof outreach.$inferSelect, 'id' | 'body' | 'typeId' | 'page' | 'category' | 'createdBy' | 'organization' | 'template' | 'templateVersion' | 'edited'>

/** Texts one person, after checking again that we may. */
async function textRecipient(ward: Ward, list: List, id: number) {
  const { group, category } = senderOf(list)
  const [person] = await db
    .select({
      token: outreachRecipients.token,
      name: members.name,
      phone: members.phone,
      mobile: members.mobile,
      agreed: isSignedUp(ward, members.mobile),
      optedOut: stoppedAll([group], members.mobile),
    })
    .from(outreachRecipients)
    .innerJoin(members, eq(members.id, outreachRecipients.memberId))
    .where(inWard(outreachRecipients, ward, eq(outreachRecipients.id, id)))
  // Deleted a moment ago.
  if (!person) return
  const reason = whyNoText(person) ?? whyNotInTest(ward, person.mobile)
  if (reason || !person.mobile) {
    await setRecipients([id], { status: 'skipped', skipReason: reason ?? 'unreadable' })
    return
  }
  const page = list.typeId === null ? list.page : `/b/${person.token}`
  const link = page && hasLink(list.body) ? await shortLink(ward, page, daysFromNow(INVITE_DAYS)) : undefined
  const status = await sendText({
    ward,
    mobile: person.mobile,
    body: fillIn(list.body, { name: person.name, link }),
    ...{ template: list.template, templateVersion: list.templateVersion, edited: list.edited },
    kind: 'list',
    category,
    authorId: list.createdBy,
    recipientId: id,
    organization: list.organization,
    group,
  })
  if (status !== null) return void (await setRecipients([id], { status: 'done' }))
  // Their text was already saved, or they turned these off, or replied STOP in the last moment.
  const [saved] = await db.select({ id: textMessages.id }).from(textMessages).where(eq(textMessages.recipientId, id))
  // Paused partway, or too many for one day. They stay on the list for later.
  if (!saved && (await whyHeld({ ward, group, leaders: [list.createdBy] }, list.createdBy))) {
    return void (await setRecipients([id], { status: 'queued', claimedAt: null }))
  }
  const why = saved ? null : await whyNotNow(ward, person.mobile, group, category)
  await setRecipients([id], saved ? { status: 'done' } : { status: 'skipped', skipReason: why === 'stopped' || !why ? 'opted_out' : why })
}

/** Whether Bird took none of these, for a reason that isn't about the people. */
async function isTrouble(ids: number[]) {
  const rows = await db
    .select({ status: textMessages.status, error: textMessages.error })
    .from(textMessages)
    .where(inArray(textMessages.recipientId, ids))
  return (
    rows.length > 0 &&
    rows.every((r) => r.status === 'unknown' || r.status === 'waiting' || (r.status === 'failed' && !isBadNumber(r.error)))
  )
}

/** Why nobody on a list can be texted right now, or null: it's paused, or whoever wrote it sent too many today. */
export const whyListHeld = (ward: Ward, list: Pick<List, 'createdBy' | 'typeId' | 'organization' | 'category'>, sender?: number) =>
  whyHeld({ ward, group: senderOf(list).group, leaders: [list.createdBy, sender] }, list.createdBy)

/** Texts the next people on a list. Stops early if Bird isn't working, so one outage doesn't spoil the whole list. */
export async function sendBatch(ward: Ward, list: List) {
  const ids = await claim(ward, list.id)
  let trouble = false
  while (ids.length > 0 && !trouble && !(await whyListHeld(ward, list))) {
    const group = ids.splice(0, TOGETHER)
    const results = await Promise.allSettled(group.map((id) => textRecipient(ward, list, id)))
    for (const r of results) {
      if (r.status === 'rejected') {
        console.error(`List ${list.id}: a text failed: ${r.reason instanceof Error ? r.reason.name : 'unknown error'}`)
      }
    }
    trouble = results.every((r) => r.status === 'rejected') || (await isTrouble(group))
  }
  if (ids.length > 0) await setRecipients(ids, { status: 'queued', claimedAt: null })
  const [counts] = await db
    .select({ waiting: sql<number>`count(*)::int` })
    .from(outreachRecipients)
    .where(inWard(outreachRecipients, ward, eq(outreachRecipients.outreachId, list.id), isWaiting))
  return { waiting: counts.waiting, trouble }
}

// Results

function outcomeOf(
  { status, waiting }: { status: typeof outreachRecipients.$inferSelect.status; waiting: boolean },
  text: { status: TextStatus; providerId: string | null; createdAt: Date } | null,
): Outcome {
  if (status === 'skipped') return 'skipped'
  if (waiting) return 'waiting'
  if (!text) return status === 'done' ? 'sent' : 'sending'
  switch (text.status) {
    case 'failed':
    case 'unknown':
    case 'delivered':
      return text.status
    case 'waiting':
      return 'sending'
    case 'queued':
      // Saved, and then the server stopped before Bird answered. It may have gone out.
      if (!text.providerId && text.createdAt.getTime() < Date.now() - 15 * 60 * 1000) return 'unknown'
      return text.providerId ? 'sent' : 'sending'
    default:
      return 'sent'
  }
}

/** Everyone on a list and what happened. */
export async function recipientsOf(
  ward: WardId,
  list: { id: number; typeId: number | null; createdAt: Date },
  presidency: Presidency,
): Promise<Recipient[]> {
  const rows = await db
    .select({
      id: outreachRecipients.id,
      memberId: members.id,
      name: members.name,
      mobile: members.mobile,
      status: outreachRecipients.status,
      skipReason: outreachRecipients.skipReason,
      waiting: sql<boolean>`${isWaiting}`,
      text: {
        id: textMessages.id,
        threadId: textMessages.threadId,
        status: textMessages.status,
        error: textMessages.error,
        providerId: textMessages.providerId,
        createdAt: textMessages.createdAt,
      },
      replied: sql<boolean>`EXISTS (
        SELECT 1 FROM text_messages r
        WHERE r.thread_id = ${textMessages.threadId} AND r.direction = 'in' AND r.id > ${textMessages.id}
          AND r.number_group = ${textMessages.numberGroup}
      )`,
    })
    .from(outreachRecipients)
    .innerJoin(members, eq(members.id, outreachRecipients.memberId))
    .leftJoin(textMessages, eq(textMessages.recipientId, outreachRecipients.id))
    .where(inWard(outreachRecipients, ward, eq(outreachRecipients.outreachId, list.id)))
    .orderBy(asc(members.name), asc(members.id))
  const booked = list.typeId === null ? null : await bookingsByMember(ward, await membersToText(ward, numbersOf(presidency)), presidency)
  return rows.map(({ mobile: _mobile, status, waiting, text, memberId, skipReason, ...row }) => ({
    ...row,
    memberId,
    skipReason,
    outcome: outcomeOf({ status, waiting }, text),
    error: text?.error ?? null,
    simulated: text?.status === 'simulated',
    threadId: text?.threadId ?? null,
    booked: list.typeId !== null && hasBooked({ booked: booked?.get(memberId) ?? [] }, list.typeId, list.createdAt),
  }))
}
