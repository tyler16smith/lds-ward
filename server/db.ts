import { neon } from '@neondatabase/serverless'
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-http'
import { drizzle as drizzlePg, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { databaseUrl } from './database-url.ts'
import * as schema from './schema.ts'

// Neon's HTTP driver has no transactions, so the type leaves them out.
// Do multi-step writes in one SQL statement instead.
type Db = Omit<PostgresJsDatabase<typeof schema>, 'transaction'>

function createDb(): Db {
  const url = databaseUrl()
  // Both drivers build queries the same way. Only db.execute() differs, see rowsOf().
  if (url.includes('neon.tech')) return drizzleNeon(neon(url), { schema }) as unknown as Db
  return drizzlePg(postgres(url, { max: 1 }), { schema })
}

export const db = createDb()

/** Rows from db.execute(). Neon wraps them in a result object and the local driver doesn't. */
export function rowsOf<T>(result: unknown) {
  return (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as T[]
}
