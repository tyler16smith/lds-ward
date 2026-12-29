import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { can } from '../shared/permissions.ts'
import { ownerText, spikesIn, toMobile, type ReportReason, type TextStats } from '../shared/texting.ts'
import { db, rowsOf } from './db.ts'
import { limit } from './rate-limit.ts'
import { portalUsers, settings, textMessages, textPauses, textReports, textThreads, wards } from './schema.ts'
import { isReal, sendSms } from './sms.ts'
import { inWard, smsNameOf, wardColumns, wardUrl, type Ward } from './ward.ts'

/** What the site's owner watches: how each ward's texts are going, and what members report. */

const DAY = 24 * 60 * 60 * 1000
const daysAgo = (days: number) => new Date(Date.now() - days * DAY)

const NONE: TextStats = { sent: 0, phones: 0, failed: 0, stopped: 0 }

/** How each ward's texts went in the last 24 hours. A ward that sent nothing isn't here. */
async function statsByWard() {
  const since = daysAgo(1).toISOString()
  // Texts we never tried aren't failures. Changing wards isn't leaving because of a text.
  const result = await db.execute(sql`
    WITH went AS (
      SELECT m.ward_id, count(*)::int AS sent, count(DISTINCT t.mobile)::int AS phones,
        (count(*) FILTER (WHERE m.status = 'failed'))::int AS failed
      FROM text_messages m JOIN text_threads t ON t.id = m.thread_id
      WHERE m.direction = 'out' AND m.claimed_at > ${since}::timestamptz AND m.status NOT IN ('waiting', 'cancelled')
        AND COALESCE(m.error, '') NOT IN ('opted_out', 'no_consent', 'turned_off', 'testing', 'stopped', 'too_late')
      GROUP BY m.ward_id
    ), quit AS (
      SELECT ward_id, count(DISTINCT mobile)::int AS stopped FROM (
        SELECT t.ward_id, t.mobile FROM text_stops s JOIN text_threads t ON t.mobile = s.mobile AND t.number_group = s."group"
        WHERE s.stopped AND s.at > ${since}::timestamptz
        UNION SELECT u.ward_id, u.mobile FROM text_signups u WHERE u.left_at > ${since}::timestamptz
          AND NOT EXISTS (SELECT 1 FROM text_signups n WHERE n.mobile = u.mobile AND n.ward_id <> u.ward_id AND n.agreed_at = u.left_at)
      ) both_ways GROUP BY ward_id
    )
    SELECT COALESCE(went.ward_id, quit.ward_id) AS "wardId", COALESCE(sent, 0) AS sent, COALESCE(phones, 0) AS phones,
      COALESCE(failed, 0) AS failed, COALESCE(stopped, 0) AS stopped
    FROM went FULL JOIN quit ON quit.ward_id = went.ward_id
  `)
  return new Map(rowsOf<TextStats & { wardId: number }>(result).map(({ wardId, ...stats }) => [wardId, stats]))
}

/** Everything on the owner's page. It's about every ward, so nothing here keeps to one. */
export async function overview() {
  const texting = await db
    .select({ ...wardColumns, name: settings.wardName, pausedAt: wards.textsPausedAt })
    .from(wards)
    .innerJoin(settings, eq(settings.id, wards.id))
    .where(eq(wards.texting, true))
    .orderBy(asc(settings.wardName), asc(wards.id))
  const ids = texting.map((w) => w.id)
  const [pauses, stats, leaders, reports] = await Promise.all([
    db.select({ what: textPauses.what }).from(textPauses),
    statsByWard(),
    ids.length === 0
      ? []
      : db
          .select({
            ...{ id: portalUsers.id, wardId: portalUsers.wardId, name: portalUsers.name, role: portalUsers.role, pausedAt: portalUsers.textsPausedAt },
            sent: sql<number>`(SELECT count(*)::int FROM text_messages m WHERE m.author_id = "portal_users"."id" AND m.direction = 'out'
              AND m.claimed_at > ${daysAgo(1).toISOString()}::timestamptz)`,
          })
          .from(portalUsers)
          .where(and(inArray(portalUsers.wardId, ids), isNull(portalUsers.releasedAt)))
          .orderBy(asc(portalUsers.name), asc(portalUsers.id)),
    db
      .select({
        id: textReports.id,
        wardName: settings.wardName,
        reason: textReports.reason,
        note: textReports.note,
        at: textReports.at,
        done: sql<boolean>`${textReports.doneAt} IS NOT NULL`,
        text: { body: textMessages.body, group: textMessages.numberGroup, at: textMessages.claimedAt },
        leader: { id: portalUsers.id, wardId: portalUsers.wardId, name: portalUsers.name },
      })
      .from(textReports)
      .innerJoin(settings, eq(settings.id, textReports.wardId))
      .leftJoin(textMessages, eq(textMessages.id, textReports.messageId))
      .leftJoin(portalUsers, eq(portalUsers.id, textMessages.authorId))
      .where(or(isNull(textReports.doneAt), gt(textReports.doneAt, daysAgo(30))))
      .orderBy(sql`${textReports.doneAt} IS NOT NULL`, desc(textReports.at)),
  ])
  return {
    everything: pauses.some((p) => p.what === 'everything'),
    groups: pauses.flatMap(({ what }) => (what === 'everything' ? [] : [what])),
    wards: texting.map(({ id, name, pausedAt }) => {
      const own = stats.get(id) ?? NONE
      return {
        ...{ id, name, ...own },
        spikes: spikesIn(own),
        paused: pausedAt !== null,
        leaders: leaders
          .filter((l) => l.wardId === id && can(l.role, 'messages'))
          .map((l) => ({ id: l.id, name: l.name, sent: l.sent, paused: l.pausedAt !== null })),
      }
    }),
    reports,
  }
}

// Telling the owner

/** Texts the site's owner, if SITE_OWNER_MOBILE is set. The page shows the same thing, so one that doesn't go loses nothing. */
async function tellOwner(ward: Ward, about: Parameters<typeof ownerText>[0], hours: number) {
  const to = toMobile(process.env.SITE_OWNER_MOBILE ?? null)
  if (!to || !isReal(to)) return false
  try {
    await limit('tell-owner', `${about} ${ward.id}`, { max: 1, minutes: hours * 60 })
  } catch {
    return false
  }
  const body = ownerText(about, smsNameOf(ward), wardUrl(ward, '/portal/text-safety'))
  const { answer } = await sendSms({ ward: null, group: 'ward', to, body, key: crypto.randomUUID() })
  return answer === 'accepted'
}

/** Looks for wards where many texts fail or many people stop. Each is told once a day. */
export async function checkForSpikes() {
  const stats = await statsByWard()
  const unusual = [...stats].filter(([, s]) => spikesIn(s).length > 0)
  if (unusual.length === 0) return 0
  const found = await db.select(wardColumns).from(wards).where(inArray(wards.id, unusual.map(([id]) => id)))
  let told = 0
  for (const [id, own] of unusual) {
    const ward = found.find((w) => w.id === id)
    for (const spike of ward ? spikesIn(own) : []) if (await tellOwner(ward!, spike, 24)) told++
  }
  return told
}

// Reports

const RECENT_DAYS = 30

const sentTo = (ward: Pick<Ward, 'id'>, mobile: string) =>
  and(
    inWard(textMessages, ward, eq(textMessages.direction, 'out')),
    inWard(textThreads, ward, eq(textThreads.mobile, mobile)),
    gt(textMessages.claimedAt, daysAgo(RECENT_DAYS)),
  )

/**
 * A ward's latest texts to a phone, for its owner to say which one they're reporting. It leaves out the words,
 * because a phone number can have a new owner.
 */
export const recentTexts = (ward: Pick<Ward, 'id'>, mobile: string) =>
  db
    .select({ id: textMessages.id, group: textThreads.numberGroup, at: sql<Date>`${textMessages.claimedAt}`.mapWith(textMessages.createdAt) })
    .from(textMessages)
    .innerJoin(textThreads, eq(textThreads.id, textMessages.threadId))
    .where(and(sentTo(ward, mobile), sql`${textMessages.status} NOT IN ('failed', 'waiting', 'cancelled')`))
    .orderBy(desc(textMessages.claimedAt), desc(textMessages.id))
    .limit(20)

/** Saves a report. Returns false if that text didn't go to this phone from this ward. */
export async function report(ward: Ward, mobile: string, { messageId, reason, note }: { messageId: number | null; reason: ReportReason; note?: string | null }) {
  if (messageId !== null) {
    const [text] = await db
      .select({ id: textMessages.id })
      .from(textMessages)
      .innerJoin(textThreads, eq(textThreads.id, textMessages.threadId))
      .where(and(sentTo(ward, mobile), eq(textMessages.id, messageId)))
    if (!text) return false
  }
  await db.insert(textReports).values({ wardId: ward.id, mobile, messageId, reason, note })
  return true
}

export const tellOwnerOfReport = (ward: Ward) => tellOwner(ward, 'report', 1)

/** Marks one finished, or opens it again. */
export const setReportDone = (id: number, done: boolean) =>
  db.update(textReports).set({ doneAt: done ? new Date() : null }).where(eq(textReports.id, id)).returning({ id: textReports.id })

/** Reports are kept as long as texts are. */
export async function deleteOldReports() {
  return (await db.delete(textReports).where(lt(textReports.at, daysAgo(365))).returning({ id: textReports.id })).length
}
