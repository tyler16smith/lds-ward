import { sql } from 'drizzle-orm'
import type { Api, ApiKey, Json } from '../shared/contract.ts'
import type { Role } from '../shared/permissions.ts'
import { app } from '../server/app.ts'
import { hashPassword } from '../server/auth.ts'
import { db } from '../server/db.ts'
import { portalUsers, settings, textSignups, wards } from '../server/schema.ts'
import { FIRST_WARD, wardApi } from '../shared/wards.ts'

export const PASSWORD = 'correct horse battery'
const passwordHash = await hashPassword(PASSWORD)

/** Empties every table and adds the first ward, with its settings. Everything here is in that ward unless it says otherwise. */
export async function resetDatabase() {
  const result = await db.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)
  const names = (result as unknown as { rows: { tablename: string }[] }).rows.map((r) => `"${r.tablename}"`)
  await db.execute(sql.raw(`TRUNCATE ${names.join(', ')} RESTART IDENTITY CASCADE`))
  await db.insert(wards).values({ slug: FIRST_WARD, texting: true, smsName: 'Test', listed: true })
  await db.insert(settings).values({
    id: 1,
    shortName: 'Test',
    city: 'Testville',
    wardName: 'Test Ward',
    stakeName: 'Test Stake',
    tagline: 'Hello',
    sacramentTime: '10:20 AM',
    secondHourTime: '11:30 AM',
    address: 'Somewhere',
    mapsQuery: 'Somewhere',
    welcomeLetter: 'Welcome',
  })
}

type Options = { body?: unknown; cookie?: string; ward?: string }

/** Calls an endpoint by its name in shared/contract.ts, in the first ward unless it says otherwise. */
export function call(method: string, path: string, { body, cookie, ward = FIRST_WARD }: Options = {}) {
  const isForm = body instanceof FormData
  return app.request(wardApi(path, ward), {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  })
}

/** Calls an endpoint that should work, and returns its typed response. */
export async function json<K extends ApiKey>(key: K, options?: Options): Promise<Json<Api[K]['res']>> {
  const [method, path] = key.split(' ')
  const res = await call(method, path, options)
  if (!res.ok) throw new Error(`${key} failed: ${res.status} ${await res.text()}`)
  return (await res.json()) as Json<Api[K]['res']>
}

/** Where the short link in a text leads. */
export async function linkIn(text: string) {
  const res = await app.request(/\/s\/\w+/.exec(text)![0])
  return res.headers.get('location')!
}

export async function addAccount(role: Role, extra: Partial<typeof portalUsers.$inferInsert> = {}) {
  const [row] = await db
    .insert(portalUsers)
    .values({ wardId: 1, name: role, email: `${role}@example.com`, role, passwordHash, ...extra })
    .returning()
  return row
}

export async function signIn(email: string, password = PASSWORD) {
  const res = await call('POST', '/api/portal/login', { body: { email, password } })
  if (res.status !== 200) throw new Error(`Sign in failed: ${res.status} ${await res.text()}`)
  return res.headers.get('set-cookie')!.split(';')[0]
}

export async function leader(role: Role) {
  const account = await addAccount(role)
  return { account, cookie: await signIn(account.email) }
}

/** The smallest valid PNG, with a marker so files can differ. */
export function png(marker = 'x') {
  const bytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode(marker)]
  return new File([new Uint8Array(bytes)], 'photo.png', { type: 'image/png' })
}

export function form(fields: Record<string, string | File>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

/** Signs phones up for a ward's texts, as if each entered a code and agreed. */
export async function signUpPhones(mobiles: string[], extra: Partial<typeof textSignups.$inferInsert> = {}) {
  await db.insert(textSignups).values(mobiles.map((mobile) => ({ wardId: 1, mobile, agreedAt: new Date(), ...extra })))
}
