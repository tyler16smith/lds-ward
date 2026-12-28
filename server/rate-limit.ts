import { createHmac } from 'node:crypto'
import { eq, lt, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { db, rowsOf } from './db.ts'
import { tooMany } from './http.ts'
import { rateLimits } from './schema.ts'

export type Limit = { max: number; minutes: number }

/**
 * Members on campus Wi-Fi can share one address, so public limits are generous.
 * They stop scripts, not a busy Sunday.
 */
export const PUBLIC_WRITE_LIMIT: Limit = { max: 60, minutes: 10 }
export const LOGIN_LIMIT: Limit = { max: 10, minutes: 15 }
export const LOGIN_ADDRESS_LIMIT: Limit = { max: 50, minutes: 15 }
/** Nobody starts many wards in an hour, and each try can tell whether an email has an account. */
export const NEW_WARD_LIMIT: Limit = { max: 10, minutes: 60 }

export function clientAddress(c: Context) {
  // Only Vercel's own header can be trusted. Anywhere else a caller could make it up.
  return (process.env.VERCEL && c.req.header('x-real-ip')) || 'local'
}

const keyFor = (action: string, who: string) =>
  createHmac('sha256', process.env.DATABASE_URL ?? '').update(`${action}\n${who}`).digest('base64url')

/** Counts one use and refuses once the limit is passed. Kept in Postgres because functions share no memory. */
export async function limit(action: string, who: string, { max, minutes }: Limit) {
  const result = await db.execute(sql`
    INSERT INTO rate_limits (key, count, resets_at)
    VALUES (${keyFor(action, who)}, 1, now() + make_interval(mins => ${minutes}::int))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.resets_at < now() THEN 1 ELSE rate_limits.count + 1 END,
      resets_at = CASE WHEN rate_limits.resets_at < now() THEN excluded.resets_at ELSE rate_limits.resets_at END
    RETURNING count
  `)
  const [row] = rowsOf<{ count: number }>(result)
  if (Number(row.count) > max) throw tooMany('Too many tries. Please wait a few minutes and try again.')
}

export async function clearLimit(action: string, who: string) {
  await db.delete(rateLimits).where(eq(rateLimits.key, keyFor(action, who)))
}

export async function purgeLimits() {
  await db.delete(rateLimits).where(lt(rateLimits.resetsAt, new Date()))
}
