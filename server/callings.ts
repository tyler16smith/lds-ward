import { and, asc, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm'
import type { PgInsertValue } from 'drizzle-orm/pg-core'
import { guessArea, isVacant, VACANT } from '../shared/callings.ts'
import { db, rowsOf } from './db.ts'
import { conflict } from './http.ts'
import { leaders, members, portalUsers } from './schema.ts'
import { inWard, type Ward } from './ward.ts'

/** What each member is called to do, by member id. */
export async function callingsByMember(ward: Ward) {
  const rows = await db
    .select({ memberId: leaders.memberId, calling: leaders.calling })
    .from(leaders)
    .where(inWard(leaders, ward, isNotNull(leaders.memberId)))
    .orderBy(asc(leaders.sortOrder), asc(leaders.id))
  const byMember = new Map<number | null, string[]>()
  for (const { memberId, calling } of rows) byMember.set(memberId, [...(byMember.get(memberId) ?? []), calling])
  return byMember
}

const upcoming = (now: string) => sql`EXISTS (
  SELECT 1 FROM appointments
  WHERE appointments.leader_id = leaders.id AND appointments.status = 'booked' AND appointments.ends_at > ${now}::timestamptz
)`

/** Refuses to release someone people are still planning to meet. */
async function mustBeFree(ward: Ward, held: { id: number; name: string }[]) {
  const now = new Date().toISOString()
  for (const { id, name } of held) {
    const busy = await db.select({ id: leaders.id }).from(leaders).where(inWard(leaders, ward, eq(leaders.id, id), upcoming(now)))
    if (busy.length > 0) throw conflict(`${name} still has upcoming appointments. Move or cancel them under Appointments first.`)
  }
}

/** Refuses to release the last person who can manage accounts, or nobody could let the next one in. */
async function mustLeaveSomeone(ward: Ward, ids: number[]) {
  const accounts = await db
    .select({ leaderId: portalUsers.leaderId })
    .from(portalUsers)
    .where(inWard(portalUsers, ward, eq(portalUsers.role, 'bishopric'), isNull(portalUsers.releasedAt)))
  const ending = accounts.filter((a) => a.leaderId !== null && ids.includes(a.leaderId))
  if (ending.length > 0 && ending.length === accounts.length) {
    throw conflict('Theirs is the only account that can manage accounts. Add one for the next member of the bishopric first.')
  }
}

/**
 * Ends the accounts of whoever holds these callings, for the statement that empties them. They're signed out right
 * away. What they wrote keeps their name.
 */
const endAccounts = (ward: Ward, id: number) => sql`ended AS (
    UPDATE portal_users SET released_at = now(), alert_mobile = NULL, alerts_ok_at = NULL, alert_backup = false, alerted_at = NULL, alert_waiting = false
    WHERE ward_id = ${ward.id} AND leader_id = ${id} AND role <> 'site_owner' AND released_at IS NULL AND EXISTS (SELECT 1 FROM old)
    RETURNING id
  ), signed_out AS (DELETE FROM sessions WHERE user_id IN (SELECT id FROM ended)), unassigned AS (
    UPDATE text_threads SET assigned_to = NULL WHERE ward_id = ${ward.id} AND assigned_to IN (SELECT id FROM ended)
  )`

/** Deletes a calling, and ends the account of whoever holds it. */
export async function removeCalling(ward: Ward, id: number) {
  await mustLeaveSomeone(ward, [id])
  const result = await db.execute(sql`
    WITH old AS (DELETE FROM leaders WHERE id = ${id} AND ward_id = ${ward.id} RETURNING id), ${endAccounts(ward, id)}
    SELECT id FROM old
  `)
  return rowsOf<{ id: number }>(result)
}

/**
 * Leaves these callings vacant. Each gets a new row, and the old one goes, along with its hours, contact details
 * and their account's access. Past appointments stay, with the name of who held them.
 */
export async function release(ward: Ward, held: { id: number; name: string }[]) {
  const people = held.filter((row) => !isVacant(row))
  await mustBeFree(ward, people)
  await mustLeaveSomeone(ward, people.map(({ id }) => id))
  const now = new Date().toISOString()
  let released = 0
  for (const { id, name } of people) {
    // One statement, so a calling is never lost halfway. It checks again, in case someone just booked.
    const result = await db.execute(sql`
      WITH old AS (
        DELETE FROM leaders WHERE id = ${id} AND ward_id = ${ward.id} AND name = ${name} AND NOT ${upcoming(now)}
        RETURNING ward_id, calling, area, listed, featured, organization, sort_order
      ), ${endAccounts(ward, id)}
      INSERT INTO leaders (ward_id, name, calling, area, listed, featured, organization, sort_order)
      SELECT ward_id, ${VACANT}, calling, area, listed, featured, organization, sort_order FROM old
      RETURNING id
    `)
    released += rowsOf(result).length
  }
  if (released < people.length) throw conflict('Something about this calling just changed. Load the page again.')
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Adds members, and what each is called to do as a calling only leaders see. Someone already listed by name with
 * that calling is linked instead of being listed twice. All one statement, so either everyone is added or nobody is.
 */
export async function addWithCallings(ward: Ward, adding: { row: typeof members.$inferInsert; calling: string | null }[]) {
  if (adding.length === 0) return
  if (!adding.some(({ calling }) => calling)) {
    await db.insert(members).values(adding.map(({ row }) => row))
    return
  }
  const [result, unlinked] = await Promise.all([
    db.execute(sql`SELECT nextval(pg_get_serial_sequence('members', 'id'))::int AS id FROM generate_series(1, ${adding.length}::int)`),
    db
      .select({ id: leaders.id, name: leaders.name, calling: leaders.calling })
      .from(leaders)
      .where(inWard(leaders, ward, isNull(leaders.memberId))),
  ])
  const ids = (rowsOf(result) as { id: number }[]).map(({ id }) => id)
  const people = adding.map(({ row, calling }, index) => ({ ...row, id: ids[index], calling }))
  // Drizzle puts the brackets around each query itself.
  const steps: SQL[] = [sql`added AS ${db.insert(members).values(people.map(({ calling: _calling, ...person }) => person)).returning({ id: members.id })}`]
  const held: PgInsertValue<typeof leaders>[] = []
  for (const { id, name, calling } of people) {
    if (!calling) continue
    const at = unlinked.findIndex((leader) => same(leader.name, name) && same(leader.calling, calling))
    if (at === -1) {
      const last = sql`(SELECT COALESCE(max(sort_order), 0) + 1 FROM leaders WHERE ward_id = ${ward.id})`
      held.push({ wardId: ward.id, name, memberId: id, calling, area: guessArea(calling), sortOrder: last })
    } else {
      const [leader] = unlinked.splice(at, 1)
      const link = db
        .update(leaders)
        .set({ memberId: id, name })
        .where(inWard(leaders, ward, and(eq(leaders.id, leader.id), isNull(leaders.memberId))))
        .returning({ id: leaders.id })
      steps.push(sql`${sql.identifier(`linked_${leader.id}`)} AS ${link}`)
    }
  }
  if (held.length > 0) steps.push(sql`called AS ${db.insert(leaders).values(held).returning({ id: leaders.id })}`)
  await db.execute(sql`WITH ${sql.join(steps, sql`, `)} SELECT count(*) FROM added`)
}

/**
 * One time, after the code that knows about `listed` is live: turns the calling typed on each member into one only
 * leaders see, in every ward. Clears what it moved, so running it again doesn't bring back a calling since released.
 */
export async function moveTypedCallings() {
  const typed = await db
    .select({ id: members.id, calling: members.calling })
    .from(members)
    .where(sql`trim(${members.calling}) <> ''`)
    .orderBy(asc(members.id))
  if (typed.length === 0) return 0
  const areas = JSON.stringify(typed.map(({ id, calling }) => ({ id, area: guessArea(calling ?? '') })))
  const result = await db.execute(sql`
    WITH typed AS (
      SELECT m.id, m.ward_id, m.name, trim(m.calling) AS calling, a.area
      FROM members m JOIN json_to_recordset(${areas}::json) AS a(id int, area text) ON a.id = m.id
      WHERE trim(m.calling) <> ''
    ), moved AS (
      INSERT INTO leaders (ward_id, name, member_id, calling, area, sort_order)
      SELECT ward_id, name, id, calling, area,
        (SELECT COALESCE(max(l.sort_order), 0) + 1 FROM leaders l WHERE l.ward_id = typed.ward_id)
      FROM typed
      WHERE NOT EXISTS (SELECT 1 FROM leaders l WHERE l.member_id = typed.id AND lower(trim(l.calling)) = lower(typed.calling))
      ORDER BY id
      RETURNING id
    ), cleared AS (
      UPDATE members SET calling = NULL WHERE id IN (SELECT id FROM typed)
    )
    SELECT count(*)::int AS count FROM moved
  `)
  return (rowsOf(result) as { count: number }[])[0].count
}
