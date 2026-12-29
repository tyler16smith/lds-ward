import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { isTurnedOff, textConsent, toMobile, welcomeText, type NumberGroup, type TextCategory } from '../shared/texting.ts'
import { db } from './db.ts'
import { appointments, textSignups, wards } from './schema.ts'
import { scheduleReminders, sendText } from './texting.ts'
import { inWard, settingsOf, smsNameOf, wardColumns, wardUrl, type Ward } from './ward.ts'

/** Who agreed to which ward's texts. Only the person can add themselves, on the texts page, with a code sent to their phone. */

type WardId = Pick<Ward, 'id'>

const active = isNull(textSignups.leftAt)

/** Someone's sign-up for a ward's texts, if they have one now. */
export async function signupFor(ward: WardId, mobile: string) {
  const [row] = await db.select().from(textSignups).where(inWard(textSignups, ward, eq(textSignups.mobile, mobile), active))
  return row ?? null
}

/** Why this text can't go to them, by what they agreed to and turned off. STOP is separate: see isOptedOut(). */
export async function whyNotSignedUp(ward: WardId, mobile: string, group: NumberGroup, category: TextCategory | null) {
  const signup = await signupFor(ward, mobile)
  if (!signup) return 'no_consent' as const
  return isTurnedOff(signup, group, category) ? ('turned_off' as const) : null
}

/** Every phone signed up for a ward's texts, with what each turned off. */
export async function signupsIn(ward: WardId) {
  const rows = await db.select().from(textSignups).where(inWard(textSignups, ward, active))
  return new Map(rows.map((row) => [row.mobile, row]))
}

/** Whether a member's phone is signed up. It names the table of `mobile`, for the same reason as stoppedAll(). */
export const isSignedUp = (ward: WardId, mobile: PgColumn) =>
  sql<boolean>`EXISTS (SELECT 1 FROM text_signups u
    WHERE u.ward_id = ${ward.id} AND u.left_at IS NULL AND u.mobile = ${mobile.table}.${sql.identifier(mobile.name)})`

/** The approved wards a phone is signed up in, always in the same order. A text from it can only go to one of these. */
export const wardsOf = (mobile: string): Promise<Ward[]> =>
  db
    .select(wardColumns)
    .from(textSignups)
    .innerJoin(wards, eq(wards.id, textSignups.wardId))
    .where(and(eq(textSignups.mobile, mobile), active, eq(wards.texting, true)))
    .orderBy(wards.id)

/**
 * Records that someone agreed, with the words they saw. The caller has checked that the phone is theirs.
 * `moved` takes them out of their other wards. One statement, so they're never left in neither.
 */
export async function signUp(ward: Ward, mobile: string, moved: boolean) {
  const before = await signupFor(ward, mobile)
  const { wardName } = await settingsOf(ward)
  const now = new Date().toISOString()
  await db.execute(sql`
    WITH signup AS (
      INSERT INTO text_signups (ward_id, mobile, agreed_at) VALUES (${ward.id}::int, ${mobile}::text, ${now}::timestamptz)
      ON CONFLICT (ward_id, mobile) DO UPDATE SET agreed_at = excluded.agreed_at, left_at = NULL
      RETURNING ward_id, mobile, off_groups, off_categories
    ), others AS (
      UPDATE text_signups SET left_at = ${now}::timestamptz
      WHERE ${moved}::boolean AND mobile = ${mobile}::text AND ward_id <> ${ward.id}::int AND left_at IS NULL
    )
    INSERT INTO text_consents (ward_id, mobile, source, wording, adult, choices, at)
    SELECT ward_id, mobile, 'texts_page', ${textConsent(wardName)}::text, true,
      jsonb_build_object('offGroups', off_groups, 'offCategories', off_categories, 'moved', ${moved}::boolean), ${now}::timestamptz
    FROM signup
  `)
  if (before) return
  await sendText({
    ward,
    mobile,
    body: welcomeText(smsNameOf(ward), wardUrl(ward, '/texts')),
    asWritten: true,
    kind: 'automatic',
    category: null,
    group: 'ward',
    organization: null,
  })
  await remindOfAppointments(ward, mobile)
}

/** Sets reminders for what they booked before they signed up. */
async function remindOfAppointments(ward: Ward, mobile: string) {
  const rows = await db
    .select({ id: appointments.id, phone: appointments.phone })
    .from(appointments)
    .where(inWard(appointments, ward, eq(appointments.status, 'booked'), gt(appointments.startsAt, new Date())))
  for (const { id, phone } of rows) if (toMobile(phone) === mobile) await scheduleReminders(id)
}

/** Ends one ward's texts. STOP and the other wards stay as they are. */
export const leave = (ward: WardId, mobile: string) =>
  db.update(textSignups).set({ leftAt: new Date() }).where(inWard(textSignups, ward, eq(textSignups.mobile, mobile), active))

export const saveChoices = (ward: WardId, mobile: string, off: Pick<typeof textSignups.$inferSelect, 'offGroups' | 'offCategories'>) =>
  db
    .update(textSignups)
    .set(off)
    .where(inWard(textSignups, ward, eq(textSignups.mobile, mobile), active))
    .returning({ id: textSignups.id })

/** The names of the other wards a phone is signed up in. Only for whoever holds that phone. */
export const otherWards = async (ward: WardId, mobile: string) => {
  const others = (await wardsOf(mobile)).filter((w) => w.id !== ward.id)
  return others.map(smsNameOf)
}

/** The wards with these ids that a phone is still signed up in, in this order. */
export async function stillIn(mobile: string, ids: number[]) {
  if (ids.length === 0) return []
  const found = (await wardsOf(mobile)).filter((w) => ids.includes(w.id))
  return ids.flatMap((id) => found.find((w) => w.id === id) ?? [])
}

/** How many people have signed up in each of these wards. */
export async function signupCounts(ids: number[]) {
  if (ids.length === 0) return new Map<number, number>()
  const rows = await db
    .select({ wardId: textSignups.wardId, people: sql<number>`count(*)::int` })
    .from(textSignups)
    .where(and(inArray(textSignups.wardId, ids), active))
    .groupBy(textSignups.wardId)
  return new Map(rows.map((r) => [r.wardId, r.people]))
}
