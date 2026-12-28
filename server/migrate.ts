import { drizzle } from 'drizzle-orm/postgres-js'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { databaseHost, databaseUrl, isLocalDatabase } from './database-url.ts'

const migrationsFolder = './drizzle'

/** Applies every new migration in one transaction, so a failure changes nothing. */
async function run() {
  const url = databaseUrl()
  if (!isLocalDatabase(url) && !process.argv.includes('--hosted')) {
    throw new Error(
      `DATABASE_URL points at ${databaseHost(url)}. Deploying migrates the real one. If you mean to do it by hand, add: -- --hosted`,
    )
  }

  // Plain Postgres, not Neon's HTTP driver, because this needs a transaction. The lock below belongs to
  // one connection, so go straight to the database instead of through Neon's pooler.
  const client = postgres(url.replace('-pooler.', '.'), { max: 1, onnotice: () => {} })
  try {
    // Two deployments at once take turns. Waiting on a busy table fails instead of holding up the site.
    await client`SELECT pg_advisory_lock(172)`
    await client`SET lock_timeout = '10s'`
    // Databases made with the old `db:push` already have the first migration's tables.
    const [state] = await client`
      SELECT to_regclass('public.settings') IS NOT NULL AS has_tables,
             to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS has_history`
    if (state.has_tables && !state.has_history) {
      const [baseline] = readMigrationFiles({ migrationsFolder })
      await client.begin(async (tx) => {
        await tx`CREATE SCHEMA IF NOT EXISTS drizzle`
        await tx`CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint)`
        await tx`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${baseline.hash}, ${baseline.folderMillis})`
      })
      console.log('Existing tables found. Marked the baseline migration as done.')
    }
    await migrate(drizzle(client), { migrationsFolder })
    console.log(`Database at ${databaseHost(url)} is up to date.`)
  } finally {
    await client.end()
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  if (err instanceof Error && err.cause) console.error(err.cause)
  process.exit(1)
})
