import bcrypt from 'bcryptjs'
import { and, eq, gt, isNull, lt, ne } from 'drizzle-orm'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { nanoid } from 'nanoid'
import type { SessionUser } from '../shared/contract.ts'
import { db } from './db.ts'
import { secureCookies } from './host.ts'
import { only } from './http.ts'
import { portalUsers, sessions, wards } from './schema.ts'
import { inWard, type Ward } from './ward.ts'

const COOKIE = 'ward_session'
const SESSION_MS = 14 * 24 * 60 * 60 * 1000
// Compared when the email is unknown, so the reply takes as long as a wrong password.
// It's the hash of something random that was never kept, and matching it still signs nobody in.
const NO_USER_HASH = '$2b$10$4ObExpu2nlWPwKkmuzmJOeUG7bQjZDf9KWAUhdVMRj2aCeJbor93q'

/** Saved in place of a password's hash. No password matches it. */
export const NO_PASSWORD = '!'

/** Whether this is a Google account of someone who runs the site, who can open every ward's portal. Commas separate them. */
const isSiteOwner = (email: string) =>
  email !== '' && (process.env.SITE_OWNER_EMAIL ?? '').split(',').some((owner) => owner.trim().toLowerCase() === email)

export const accountColumns = {
  id: portalUsers.id,
  email: portalUsers.email,
  name: portalUsers.name,
  role: portalUsers.role,
  mustChangePassword: portalUsers.mustChangePassword,
  leaderId: portalUsers.leaderId,
  releasedAt: portalUsers.releasedAt,
}

const userColumns = { ...accountColumns, wardId: portalUsers.wardId, ward: wards.slug, texting: wards.texting }

export const hashPassword = (password: string) => bcrypt.hash(password, 10)

export async function login(c: Context, email: string, password: string): Promise<SessionUser | null> {
  const [found] = await db
    .select({ ...userColumns, passwordHash: portalUsers.passwordHash })
    .from(portalUsers)
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(and(eq(portalUsers.email, email.toLowerCase()), isNull(portalUsers.releasedAt)))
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
export async function startSession(c: Context, userId: number, ownerEmail: string | null = null) {
  const id = nanoid(32)
  const expiresAt = new Date(Date.now() + SESSION_MS)
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()))
  await db.insert(sessions).values({ id, userId, ownerEmail, expiresAt })
  setCookie(c, COOKIE, id, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    expires: expiresAt,
    secure: secureCookies(),
  })
}

export async function logout(c: Context) {
  const id = getCookie(c, COOKIE)
  if (id) await db.delete(sessions).where(eq(sessions.id, id))
  deleteCookie(c, COOKIE, { path: '/' })
}

/**
 * The owner's account in this ward: their own if its bishopric gave them one, or else one we make. What
 * someone writes belongs to an account in the same ward, so one account can't cover them all. Everyone who
 * runs the site shares the one we make.
 */
async function ownerAccount(email: string, ward: Pick<Ward, 'id'>) {
  const [own] = await db
    .select({ id: portalUsers.id })
    .from(portalUsers)
    .where(inWard(portalUsers, ward, eq(portalUsers.email, email), eq(portalUsers.role, 'bishopric'), isNull(portalUsers.releasedAt)))
  if (own) return own.id
  const made = { name: 'Site owner', role: 'site_owner' as const, passwordHash: NO_PASSWORD }
  const rows = await db
    .insert(portalUsers)
    // Not a real address, so nobody can sign in with it or already have it.
    .values({ ...made, wardId: ward.id, email: `site-owner:${ward.id}` })
    .onConflictDoUpdate({ target: portalUsers.email, set: made })
    .returning({ id: portalUsers.id })
  return only(rows).id
}

/** Signs in whoever Google says this is. `ward` is where they started. Null if they have no account. */
export async function loginWithGoogle(c: Context, email: string, ward: Ward): Promise<{ ward: string } | null> {
  if (isSiteOwner(email)) {
    await startSession(c, await ownerAccount(email, ward), email)
    return { ward: ward.slug }
  }
  const [user] = await db
    .select(userColumns)
    .from(portalUsers)
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(and(eq(portalUsers.email, email), isNull(portalUsers.releasedAt)))
  if (!user) return null
  if (user.mustChangePassword) {
    // Whoever made the account knows its temporary password. Google has shown whose it is, so end that password.
    await db
      .update(portalUsers)
      .set({ passwordHash: NO_PASSWORD, mustChangePassword: false })
      .where(eq(portalUsers.id, user.id))
    await db.delete(sessions).where(eq(sessions.userId, user.id))
  }
  await startSession(c, user.id)
  return { ward: user.ward }
}

export const hasSession = (c: Context) => Boolean(getCookie(c, COOKIE))

/** Who is signed in. Name the ward the request is for, so the site's owner gets their account in it. */
export async function currentUser(c: Context, ward?: Pick<Ward, 'id'>): Promise<SessionUser | null> {
  const id = getCookie(c, COOKIE)
  if (!id) return null
  const [found] = await db
    .select({ ...userColumns, ownerEmail: sessions.ownerEmail })
    .from(sessions)
    .innerJoin(portalUsers, eq(portalUsers.id, sessions.userId))
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date()), isNull(portalUsers.releasedAt)))
    .limit(1)
  if (!found) return null
  const { ownerEmail, ...user } = found
  if (ownerEmail === null) return user
  // Taking someone out of the setting ends their sessions.
  if (!isSiteOwner(ownerEmail)) return null
  if (!ward || ward.id === user.wardId) return { ...user, mustChangePassword: false }
  const userId = await ownerAccount(ownerEmail, ward)
  await db.update(sessions).set({ userId }).where(eq(sessions.id, id))
  return { ...(await userById(userId)), mustChangePassword: false }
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
