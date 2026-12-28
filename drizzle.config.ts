import { defineConfig } from 'drizzle-kit'

// Only `drizzle-kit generate` is used, and it needs no database.
// `npm run db:migrate` applies the migrations.
export default defineConfig({
  schema: './server/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
})
