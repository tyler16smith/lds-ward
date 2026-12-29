import { eq, sql } from 'drizzle-orm'
import { DAY_LIMITS, type NumberGroup } from '../shared/texting.ts'
import { db, rowsOf } from './db.ts'
import { portalUsers, textPauses, wards } from './schema.ts'
import { inWard, type Ward } from './ward.ts'

/**
 * What the site's owner paused, and how many texts leaders can send in a day. A pause holds texts that are waiting,
 * and they go out once it ends, if they aren't too late. Nothing pauses a text that Bird already has.
 */

type WardId = Pick<Ward, 'id'>

/** Who or what is sending. `leaders` is whoever wrote it and whoever is sending it. */
export type Sending = { ward: WardId | null; group: NumberGroup; leaders?: (number | null | undefined)[] }

const ASK = 'The person who runs this site can turn them back on.'

/** Why these texts are paused, in words for a leader, or null. */
export async function whyPaused({ ward, group, leaders = [] }: Sending) {
  const ids = leaders.filter((id) => typeof id === 'number').join(',')
  const id = ward?.id ?? null
  const result = await db.execute(sql`
    SELECT EXISTS (SELECT 1 FROM text_pauses WHERE what IN ('everything', ${group}::text)) AS shared,
      EXISTS (SELECT 1 FROM wards WHERE id = ${id}::int AND texts_paused_at IS NOT NULL) AS ward,
      EXISTS (SELECT 1 FROM portal_users WHERE ward_id = ${id}::int AND texts_paused_at IS NOT NULL
        AND id = ANY(string_to_array(${ids}::text, ',')::int[])) AS leader
  `)
  const [paused] = rowsOf<{ shared: boolean; ward: boolean; leader: boolean }>(result)
  if (paused.shared) return `Texts are paused for now. ${ASK}`
  if (paused.ward) return `This ward’s texts are paused. ${ASK}`
  return paused.leader ? `Texts from this leader are paused. ${ASK}` : null
}

/** For the job that sends waiting texts: leaves out the paused ones, so they keep waiting. */
export const notPaused = sql`
  NOT EXISTS (SELECT 1 FROM text_pauses p WHERE p.what IN ('everything', text_messages.number_group))
  AND NOT EXISTS (SELECT 1 FROM wards w WHERE w.id = text_messages.ward_id AND w.texts_paused_at IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM portal_users u WHERE u.id = text_messages.author_id AND u.texts_paused_at IS NOT NULL)`

/** Why a leader can't send this many more texts today, or null. Several sent at the same moment can go a few over. */
export async function whyTooMany(ward: WardId, leader: number | null | undefined, more = 1) {
  const result = await db.execute(sql`
    SELECT count(*)::int AS ward, (count(*) FILTER (WHERE author_id = ${leader ?? null}::int))::int AS leader
    FROM text_messages
    WHERE ward_id = ${ward.id}::int AND direction = 'out' AND kind <> 'automatic' AND status NOT IN ('failed', 'cancelled')
      AND created_at > ${new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()}::timestamptz
  `)
  const [sent] = rowsOf<{ ward: number; leader: number }>(result)
  const whose = sent.leader + more > DAY_LIMITS.leader ? 'leader' : sent.ward + more > DAY_LIMITS.ward ? 'ward' : null
  if (!whose) return null
  const left = Math.max(0, DAY_LIMITS[whose] - sent[whose])
  return `${whose === 'leader' ? 'One leader' : 'A ward'} can send ${DAY_LIMITS[whose].toLocaleString('en-US')} texts in 24 hours, and ${left === 0 ? 'none are' : `${left} ${left === 1 ? 'is' : 'are'}`} left. Try again tomorrow.`
}

/** Why a leader's text can't go right now, whoever it's to, or null. */
export const whyHeld = async (sending: Sending & { ward: WardId }, author: number | null | undefined, more = 1) =>
  (await whyPaused(sending)) ?? (await whyTooMany(sending.ward, author, more))

export type Pausing =
  | { what: 'everything' }
  | { what: 'number'; group: NumberGroup }
  | { what: 'ward'; wardId: number }
  | { what: 'leader'; wardId: number; userId: number }

/** Pauses something, or ends its pause. Returns whether it exists. */
export async function setPaused(which: Pausing, paused: boolean) {
  const values = { textsPausedAt: paused ? new Date() : null }
  switch (which.what) {
    case 'everything':
    case 'number': {
      const what = which.what === 'number' ? which.group : which.what
      if (paused) await db.insert(textPauses).values({ what }).onConflictDoNothing()
      else await db.delete(textPauses).where(eq(textPauses.what, what))
      return true
    }
    case 'ward':
      return (await db.update(wards).set(values).where(eq(wards.id, which.wardId)).returning({ id: wards.id })).length > 0
    case 'leader': {
      const own = inWard(portalUsers, { id: which.wardId }, eq(portalUsers.id, which.userId))
      return (await db.update(portalUsers).set(values).where(own).returning({ id: portalUsers.id })).length > 0
    }
  }
}
