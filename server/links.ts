import { and, eq, gt, lt, sql } from 'drizzle-orm'
import { INVITE_DAYS } from '../shared/outreach.ts'
import { db } from './db.ts'
import { appUrl } from './host.ts'
import { shortLinks, wards } from './schema.ts'
import { linkToken, SHORT_LENGTH } from './tokens.ts'
import type { Ward } from './ward.ts'

/** Short links for texts. Opening one only goes to a page. It never confirms, books or shows anything by itself. */

const DAY = 24 * 60 * 60 * 1000
export const daysFromNow = (days: number) => new Date(Date.now() + days * DAY)

/** The start of every short link. The rest is SHORT_LENGTH characters. */
export const linkStart = () => `${appUrl()}/s/`

/** A short address for a ward's page. The same page keeps the same one, which lasts until the latest time asked for. */
export async function shortLink(ward: Pick<Ward, 'id'>, path: string, expiresAt = daysFromNow(INVITE_DAYS)) {
  const [row] = await db
    .insert(shortLinks)
    .values({ token: linkToken(SHORT_LENGTH), wardId: ward.id, path, expiresAt })
    .onConflictDoUpdate({
      target: [shortLinks.wardId, shortLinks.path],
      set: { expiresAt: sql`GREATEST(${shortLinks.expiresAt}, excluded.expires_at)` },
    })
    .returning({ token: shortLinks.token })
  return linkStart() + row.token
}

export const deleteOldLinks = async () =>
  (await db.delete(shortLinks).where(lt(shortLinks.expiresAt, new Date())).returning({ wardId: shortLinks.wardId })).length

/** The page a short link opens, or null if it stopped working. Any ward's, because the link itself says which. */
export async function openLink(token: string) {
  const [found] = await db
    .select({ path: shortLinks.path, slug: wards.slug })
    .from(shortLinks)
    .innerJoin(wards, eq(wards.id, shortLinks.wardId))
    .where(and(eq(shortLinks.token, token), gt(shortLinks.expiresAt, new Date())))
  return found ?? null
}
