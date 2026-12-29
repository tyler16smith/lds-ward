import { and, eq, or, inArray, type SQL } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { db } from './db.ts'
import { only } from './http.ts'
import { settings, wardOldSlugs, wards } from './schema.ts'
import { appUrl } from './host.ts'

/** The ward a request is for. */
export type Ward = Pick<typeof wards.$inferSelect, 'id' | 'slug' | 'texting' | 'smsName'>

export const wardColumns = { id: wards.id, slug: wards.slug, texting: wards.texting, smsName: wards.smsName }

/**
 * Only this ward's rows, and any other conditions. Every query on a ward-owned table uses it,
 * including one that finds a row by its id, because an id can come from another ward.
 */
export const inWard = (table: { wardId: PgColumn }, ward: Pick<Ward, 'id'>, ...where: (SQL | undefined)[]) =>
  and(eq(table.wardId, ward.id), ...where)

/** The ward at this address, or one it used to have. */
export async function wardAt(slug: string): Promise<Ward> {
  const old = db.select({ id: wardOldSlugs.wardId }).from(wardOldSlugs).where(eq(wardOldSlugs.slug, slug))
  return only(
    await db.select(wardColumns).from(wards).where(or(eq(wards.slug, slug), inArray(wards.id, old))),
    'We couldn’t find that ward.',
  )
}

export async function wardById(id: number): Promise<Ward> {
  return only(await db.select(wardColumns).from(wards).where(eq(wards.id, id)), 'We couldn’t find that ward.')
}

export const settingsOf = async (ward: Pick<Ward, 'id'>) =>
  only(await db.select().from(settings).where(eq(settings.id, ward.id)), 'This ward isn’t set up yet.')

/** What a ward's texts call it. */
export const smsNameOf = (ward: Pick<Ward, 'smsName'>) => ward.smsName ?? 'your ward'

/** The full address of one of a ward's pages, for texts, calendars and other places outside the site. */
export const wardUrl = (ward: Pick<Ward, 'slug'>, path: string) => `${appUrl()}/${ward.slug}${path}`
