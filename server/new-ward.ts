import { eq, sql } from 'drizzle-orm'
import { settingsInput } from '../shared/inputs.ts'
import { isWardSlug } from '../shared/wards.ts'
import { hashPassword } from './auth.ts'
import { databaseHost, databaseUrl, isLocalDatabase } from './database-url.ts'
import { db, rowsOf } from './db.ts'
import { conflict } from './http.ts'
import { wardOldSlugs, wards } from './schema.ts'

/** What most wards offer. Their leaders choose who holds each one, and can change the rest. */
export const usualTypes = [
  { slug: 'bishop', name: 'Meet with the Bishop', description: 'Schedule time with the bishop.', minutes: 30, listed: true },
  { slug: 'tr_renewal', name: 'Temple Recommend Renewal', description: 'Renew a temple recommend.', minutes: 15, listed: true },
  { slug: 'living_ordinance', name: 'Initial Living Ordinance Interview', description: 'Interview for living ordinances.', minutes: 30, listed: true },
  { slug: 'endorsement', name: 'Ecclesiastical Endorsement', description: 'BYU ecclesiastical endorsement.', minutes: 15, listed: true },
  { slug: 'tithing', name: 'Tithing Declaration', description: 'Annual tithing declaration.', minutes: 15, listed: true },
  { slug: 'other_leader', name: 'Meet with Other Ward Leader', description: 'Meet with a counselor or other leader.', minutes: 30, listed: true },
  { slug: 'ministering', name: 'Ministering Interview', description: 'Talk about your ministering assignment.', minutes: 15, listed: false },
]

/** `mover` is the ward that wants the address, if there is one. It may go back to one it used to have. */
async function mustBeFree(slug: string, mover?: string) {
  if (!isWardSlug(slug)) throw new Error('Use lowercase words and numbers with a hyphen between them, like "provo-ysa-180".')
  const [now] = await db.select({ id: wards.id }).from(wards).where(eq(wards.slug, slug))
  const [before] = await db
    .select({ owner: wards.slug })
    .from(wardOldSlugs)
    .innerJoin(wards, eq(wards.id, wardOldSlugs.wardId))
    .where(eq(wardOldSlugs.slug, slug))
  if (now || (before && before.owner !== mover)) throw conflict(`“${slug}” is a ward’s address, or used to be. Choose another.`)
}

/** Until the second wards migration has run, a row saved without a ward goes to the first one. */
async function mustBeStrict() {
  const result = await db.execute(sql`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'members' AND column_name = 'ward_id' AND column_default IS NULL
  `)
  if (rowsOf(result).length === 0) throw new Error('Run the newest migration first: npm run db:migrate')
}

export type NewWard = {
  slug: string
  settings: Parameters<typeof settingsInput.parse>[0]
  account: { name: string; email: string; password: string }
  /** On the front page. Only for wards we know are real. */
  listed?: boolean
  /** For a password they chose themselves. Otherwise it's temporary. */
  ownPassword?: boolean
}

export const welcomeLetter = (wardName: string) =>
  `Welcome to the ${wardName}.\n\nWhether you are a member of The Church of Jesus Christ of Latter-day Saints or just visiting, you are welcome here.`

/** BYU's name for the semester this date is in. */
export function semesterOf(date: string) {
  const [year, month] = date.split('-')
  return `${Number(month) < 5 ? 'Winter' : Number(month) < 9 ? 'Spring and Summer' : 'Fall'} ${year}`
}

/** Which rule a failed write broke. Each database driver keeps the name somewhere else. */
function brokenRule(err: unknown) {
  const cause = (err as Error).cause as { constraint_name?: string; constraint?: string } | undefined
  return cause?.constraint_name ?? cause?.constraint ?? ''
}

/** Adds a ward with its settings, the usual appointment types, and one bishopric account. */
export async function addWard({ slug, settings, account, listed = false, ownPassword = false }: NewWard) {
  await mustBeStrict()
  await mustBeFree(slug)
  const site = settingsInput.parse(settings)
  const passwordHash = await hashPassword(account.password)
  // One statement, so a failure, like an email that's taken, leaves nothing behind.
  const work = db.execute(sql`
    WITH ward AS (
      INSERT INTO wards (slug, listed) VALUES (${slug}, ${listed}) RETURNING id
    ), site AS (
      INSERT INTO settings (
        id, ward_name, short_name, city, temple, stake_name, tagline, sacrament_time, second_hour_time,
        address, maps_query, groupme_url, welcome_letter, semester
      )
      SELECT id, ${site.wardName}, ${site.shortName}, ${site.city}, ${site.temple ?? null}, ${site.stakeName},
        ${site.tagline}, ${site.sacramentTime}, ${site.secondHourTime}, ${site.address}, ${site.mapsQuery},
        ${site.groupmeUrl ?? null}, ${site.welcomeLetter}, ${site.semester}
      FROM ward
    ), types AS (
      INSERT INTO appointment_types (ward_id, slug, name, description, minutes, listed)
      SELECT ward.id, t.slug, t.name, t.description, t.minutes, t.listed
      FROM ward, jsonb_to_recordset(${JSON.stringify(usualTypes)}::text::jsonb)
        AS t(slug text, name text, description text, minutes int, listed boolean)
    ), account AS (
      INSERT INTO portal_users (ward_id, email, name, password_hash, role, must_change_password)
      SELECT id, ${account.email.trim().toLowerCase()}, ${account.name}, ${passwordHash}, 'bishopric', ${!ownPassword}::boolean FROM ward
      RETURNING id
    )
    SELECT ward.id, account.id AS user_id FROM ward, account
  `)
  const result = await work.catch((err: unknown) => {
    if (/^portal_users_email/.test(brokenRule(err))) throw conflict('That email already has an account.')
    if (/^wards_slug/.test(brokenRule(err))) throw conflict('Another ward just took that address. Choose another.')
    throw err
  })
  const [row] = rowsOf<{ id: number; user_id: number }>(result)
  return { id: row.id, userId: row.user_id }
}

/** Changes a ward's address. The old one keeps working, and no other ward can take it, but this one can go back. */
export async function renameWard(from: string, to: string) {
  await mustBeFree(to, from)
  const result = await db.execute(sql`
    WITH ward AS (
      UPDATE wards SET slug = ${to} WHERE slug = ${from} RETURNING id
    ), back AS (
      DELETE FROM ward_old_slugs WHERE slug = ${to} AND ward_id IN (SELECT id FROM ward)
    ), old AS (
      INSERT INTO ward_old_slugs (slug, ward_id) SELECT ${from}, id FROM ward
    )
    SELECT id FROM ward
  `)
  if (rowsOf(result).length === 0) throw new Error(`No ward is at "${from}".`)
}

/** Runs a script, and refuses a hosted database unless it was meant. */
export function script(work: () => Promise<void>) {
  const run = async () => {
    const url = databaseUrl()
    if (!isLocalDatabase(url) && !process.argv.includes('--hosted')) {
      throw new Error(`DATABASE_URL points at ${databaseHost(url)}. If you mean to change it, add: --hosted`)
    }
    await work()
  }
  run().then(
    () => process.exit(0),
    (err: unknown) => {
      const { cause, message } = err as Error
      // A failed query's message lists what it was given, so don't show it.
      console.error(cause instanceof Error ? cause.message : message)
      process.exit(1)
    },
  )
}
