import { and, asc, eq, exists, gte, isNotNull, lte, sql } from 'drizzle-orm'
import { canSendList, nextRepeat, retriesSince, senderOf, whoGetsRepeat } from '../shared/outreach.ts'
import { addDays, wardToday } from '../shared/time.ts'
import { db } from './db.ts'
import { chosenMembers, directoryOf, isWaiting, sendBatch, whyListHeld } from './outreach.ts'
import { whyPaused } from './pauses.ts'
import { ownTypes } from './presidency.ts'
import { openTimesFor } from './schedule.ts'
import { appointmentTypes, outreach, outreachRecipients, outreachRepeats, wards } from './schema.ts'
import { textingMode } from './sms.ts'
import { wardColumns, type Ward } from './ward.ts'
import { mayGo } from './writing.ts'

/** Sends the lists that repeat. A job runs this once a day, around noon in the ward (see `crons` in vercel.json). */

type Repeat = typeof outreachRepeats.$inferSelect

/** How late one may go out. After that it waits for its next date, so two never come close together. */
const LATE_DAYS = 14
/** Vercel stops a function after 5 minutes. Whoever is left is texted the next day. */
const TIME_LIMIT = 4 * 60 * 1000

/** When it goes out if not on its next date. Never today or earlier. */
export function dateAfter({ startsOn, months, week, nextOn }: Pick<Repeat, 'startsOn' | 'months' | 'week' | 'nextOn'>) {
  const today = wardToday()
  return nextRepeat(startsOn, months, week, nextOn > today ? nextOn : today)
}

/** Whether a booking link would open a page with times to choose. */
async function hasTimes(ward: Ward, { typeId, organization }: Repeat) {
  if (typeId === null) return true
  const [type] = await db.select().from(appointmentTypes).where(and(eq(appointmentTypes.id, typeId), ownTypes(ward, organization)))
  return type !== undefined && (await openTimesFor(type)).times.length > 0
}

/** Turns one that's due into an ordinary list. Returns false if it has to wait for another day. */
async function makeList(ward: Ward, repeat: Repeat) {
  const isLate = repeat.nextOn < addDays(wardToday(), -LATE_DAYS)
  if (!isLate && (!mayGo({ kind: 'list', ...repeat }) || !(await hasTimes(ward, repeat)))) return false
  const sender = senderOf(repeat)
  if (!isLate && (await whyPaused({ ward, group: sender.group, leaders: [repeat.createdBy] }))) return false
  const { people, groups } = await directoryOf(ward, repeat.organization, [sender.group])
  const chosen = isLate ? [] : whoGetsRepeat(people, groups, repeat.rule, repeat.typeId, sender).map((p) => p.id)
  const members = chosenMembers(ward, repeat.organization, chosen)
  // One statement. Moving the date is what claims it, so running this twice makes one list, and
  // someone who pressed Skip or Stop a moment ago wins.
  await db.execute(sql`
    WITH due AS (
      UPDATE outreach_repeats SET next_on = ${dateAfter(repeat)}::date
      WHERE ward_id = ${ward.id}::int AND id = ${repeat.id}::int AND next_on = ${repeat.nextOn}::date RETURNING *
    ), list AS (
      INSERT INTO outreach (ward_id, request_key, body, type_id, page, category, template, template_version, edited, audience, created_by, organization, repeat_id, created_at)
      SELECT ward_id, ${`repeat-${repeat.id}-${repeat.nextOn}`}::text, body, type_id, page, category, template, template_version, edited, audience, created_by, organization, id, ${new Date().toISOString()}::timestamptz
      FROM due WHERE EXISTS (SELECT 1 FROM ${members})
      RETURNING id
    )
    INSERT INTO outreach_recipients (ward_id, outreach_id, member_id, token)
    SELECT m.ward_id, list.id, m.id, c.token FROM list, ${members} ORDER BY m.name, m.id
  `)
  return true
}

/** Texts everyone still waiting, on these lists only. One that a leader sent waits for them to press Continue. */
async function sendWaiting(stopAt: number) {
  // Every ward's, because no leader is asking. Each list goes out as its own ward.
  const rows = await db
    .select({ list: outreach, ward: wardColumns })
    .from(outreach)
    .innerJoin(wards, eq(wards.id, outreach.wardId))
    .where(
      and(
        isNotNull(outreach.repeatId),
        gte(outreach.createdAt, retriesSince()),
        exists(
          db
            .select({ id: outreachRecipients.id })
            .from(outreachRecipients)
            .where(and(eq(outreachRecipients.outreachId, outreach.id), isWaiting)),
        ),
      ),
    )
    .orderBy(asc(outreach.id))
  let left = 0
  for (const { list, ward } of rows) {
    if (textingMode(ward) === 'off' || !mayGo({ kind: 'list', ...list })) continue
    if (await whyListHeld(ward, list)) continue
    let waiting = 1
    let trouble = false
    while (waiting > 0 && !trouble && Date.now() < stopAt && canSendList() && !(await whyListHeld(ward, list))) ({ waiting, trouble } = await sendBatch(ward, list))
    if (waiting > 0) left++
  }
  return left
}

/** Makes the lists that are due and sends them. Safe to run again: nobody is texted twice. */
export async function sendRepeats() {
  const done = { handled: 0, postponed: 0, failed: 0, unfinished: 0 }
  if (!canSendList()) return done
  const stopAt = Date.now() + TIME_LIMIT
  // Every ward's, as above.
  const due = await db
    .select({ repeat: outreachRepeats, ward: wardColumns })
    .from(outreachRepeats)
    .innerJoin(wards, eq(wards.id, outreachRepeats.wardId))
    .where(lte(outreachRepeats.nextOn, wardToday()))
    .orderBy(asc(outreachRepeats.id))
  for (const { repeat, ward } of due) {
    try {
      if (textingMode(ward) !== 'off' && (await makeList(ward, repeat))) done.handled++
      else done.postponed++
    } catch (err) {
      done.failed++
      console.error(`Repeat ${repeat.id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
    }
  }
  done.unfinished = await sendWaiting(stopAt)
  return done
}
