import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { afterAll, vi } from 'vitest'

declare global {
  // oxlint-disable-next-line no-var
  var queryLog: string[] | undefined
}

// Every test file gets its own database, built by the real migrations.
vi.mock('../server/db.ts', async (importOriginal) => {
  // tests/wards.test.ts reads the queries, to catch one that forgets which ward it's for.
  const logger = { logQuery: (query: string) => void globalThis.queryLog?.push(query) }
  const db = drizzle(new PGlite({ extensions: { btree_gist } }), { logger })
  await migrate(db, { migrationsFolder: './drizzle' })
  return { ...(await importOriginal<object>()), db }
})

process.env.UPLOAD_DIR = mkdtempSync(path.join(tmpdir(), 'ward-uploads-'))
afterAll(() => rmSync(process.env.UPLOAD_DIR!, { recursive: true, force: true }))
