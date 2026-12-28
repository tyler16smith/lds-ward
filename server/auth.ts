import bcrypt from 'bcryptjs'
import { and, eq, gt, lt, ne } from 'drizzle-orm'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { nanoid } from 'nanoid'
import type { SessionUser } from '../shared/contract.ts'
import { db } from './db.ts'
import { only } from './http.ts'
import { portalUsers, sessions, wards } from './schema.ts'

const COOKIE = 'ward_session'
const SESSION_MS = 14 * 24 * 60 * 60 * 1000
// Compared when the email is unknown, so the reply takes as long as a wrong password.
const NO_USER_HASH = bcrypt.hashSync(nanoid(), 10)

export const accountColumns = {
  id: portalUsers.id,
  email: portalUsers.email,
  name: portalUsers.name,
  role: portalUsers.role,
  mustChangePassword: portalUsers.mustChangePassword,
  leaderId: portalUsers.leaderId,
}

const userColumns = { ...accountColumns, wardId: portalUsers.wardId, ward: wards.slug, texting: wards.texting }

export const hashPassword = (password: string) => bcrypt.hash(password, 10)

export async function login(c: Context, email: string, password: string): Promise<SessionUser | null> {
  const [found] = await db
    .select({ ...userColumns, passwordHash: portalUsers.passwordHash })
    .from(portalUsers)
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(eq(portalUsers.email, email.toLowerCase()))
    .limit(1)
  const matches = await bcrypt.compare(password, found?.passwordHash ?? NO_USER_HASH)
  if (!found || !matches) return null

  const { passwordHash: _, ...user } = found
  await startSession(c, user.id)
  return user
}

export async function userById(id: number): Promise<SessionUser> {
  const rows = await db
    .select(userColumns)
    .from(portalUsers)
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(eq(portalUsers.id, id))
  return only(rows)
}

/** Signs someone in on this browser. Only after checking who they are. */
export async function startSession(c: Context, userId: number) {
  const id = nanoid(32)
  const expiresAt = new Date(Date.now() + SESSION_MS)
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()))
  await db.insert(sessions).values({ id, userId, expiresAt })
  setCookie(c, COOKIE, id, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    expires: expiresAt,
    secure: process.env.VERCEL === '1' || process.env.NODE_ENV === 'production',
  })
}

export async function logout(c: Context) {
  const id = getCookie(c, COOKIE)
  if (id) await db.delete(sessions).where(eq(sessions.id, id))
  deleteCookie(c, COOKIE, { path: '/' })
}

export async function currentUser(c: Context): Promise<SessionUser | null> {
  const id = getCookie(c, COOKIE)
  if (!id) return null
  const [user] = await db
    .select(userColumns)
    .from(sessions)
    .innerJoin(portalUsers, eq(portalUsers.id, sessions.userId))
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())))
    .limit(1)
  return user ?? null
}

/** Returns false if the current password is wrong. Signs out every other device. */
export async function changePassword(c: Context, userId: number, current: string, next: string) {
  const [user] = await db
    .select({ passwordHash: portalUsers.passwordHash })
    .from(portalUsers)
    .where(eq(portalUsers.id, userId))
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) return false
  await db
    .update(portalUsers)
    .set({ passwordHash: await hashPassword(next), mustChangePassword: false })
    .where(eq(portalUsers.id, userId))
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.id, getCookie(c, COOKIE) ?? '')))
  return true
}
