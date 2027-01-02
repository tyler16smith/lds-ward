import { createHash } from 'node:crypto'
import { and, eq, gt, isNull, lt, ne, sql } from 'drizzle-orm'
import { hashPassword } from './auth.ts'
import { db, rowsOf } from './db.ts'
import type { EmailContent } from './email-layout.ts'
import { sendMail } from './mail.ts'
import { passwordLinks, portalUsers, sessions, settings, wards } from './schema.ts'
import { linkToken } from './tokens.ts'
import { inWard, wardUrl, type Ward } from './ward.ts'

/**
 * Emailed links for choosing a password. Opening one proves the email is theirs. Each works once, and the
 * secret sits after the #, which browsers never send to a server.
 */

const HOUR = 60 * 60 * 1000
const INVITE_HOURS = 7 * 24
const RESET_HOURS = 1

const hashOf = (token: string) => createHash('sha256').update(token).digest('base64url')

/** Anyone can start a ward and name it anything, so a name that looks like a link or an address stays out of email. */
const plain = (name: string) => (/[:/@\n]|\.\w/.test(name) ? null : name.trim() || null)

/** Everyone who can sign in to an account of their own. The site owner's isn't one. */
const canSignIn = and(isNull(portalUsers.releasedAt), ne(portalUsers.role, 'site_owner'))

const columns = {
  id: portalUsers.id,
  email: portalUsers.email,
  name: portalUsers.name,
  isNew: portalUsers.mustChangePassword,
  slug: wards.slug,
  wardName: settings.wardName,
}

const accounts = () =>
  db
    .select(columns)
    .from(portalUsers)
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .innerJoin(settings, eq(settings.id, portalUsers.wardId))

type Found = Awaited<ReturnType<typeof accounts>>[number]

async function sendLink(account: Found, invited: boolean) {
  const token = linkToken()
  const hours = invited ? INVITE_HOURS : RESET_HOURS
  await db.insert(passwordLinks).values({ tokenHash: hashOf(token), userId: account.id, expiresAt: new Date(Date.now() + hours * HOUR) })
  const ward = plain(account.wardName) ?? 'your ward'
  const first = plain(account.name)?.split(/\s+/)[0]
  const content: EmailContent = {
    heading: plain(account.wardName) ?? 'Your ward’s site',
    paragraphs: [
      first ? `Hi ${first},` : 'Hi,',
      ...(invited
        ? [`You have an account on the leader portal for ${ward}. Set it up with your Google account or a password you choose.`, 'This link works once, for 7 days.']
        : [`Here’s your link to choose a password for the ${ward} leader portal.`, 'It works once, for an hour.']),
    ],
    action: { href: wardUrl(account, `/password#${token}`), label: invited ? 'Set up your account' : 'Choose a password' },
    footer: invited
      ? 'You got this because a ward leader added your email. If you weren’t expecting it, you can ignore it.'
      : 'You got this because someone asked for it on the sign-in page. If it wasn’t you, ignore it and nothing changes.',
  }
  await sendMail({ to: account.email, subject: invited ? `Your leader account for ${ward}` : 'Choose your password', content })
}

/** Emails someone a leader of this ward added. */
export async function sendInvite(ward: Pick<Ward, 'id'>, userId: number) {
  const [account] = await accounts().where(inWard(portalUsers, ward, eq(portalUsers.id, userId), canSignIn))
  if (account) await sendLink(account, true)
}

/** Emails a link if there's an account. Never say whether there was. */
export async function sendPasswordLink(email: string) {
  const [account] = await accounts().where(and(eq(portalUsers.email, email), canSignIn))
  if (account) await sendLink(account, false)
}

/** Whose link this is, or null if it was used, expired, or never was one. */
export async function readLink(token: string) {
  const [found] = await accounts()
    .innerJoin(passwordLinks, eq(passwordLinks.userId, portalUsers.id))
    .where(and(eq(passwordLinks.tokenHash, hashOf(token)), gt(passwordLinks.expiresAt, new Date()), canSignIn))
  return found ? { email: found.email, isNew: found.isNew } : null
}

/** Saves the password and uses up the link, in one statement so it can't work twice. Returns whose it was, or null. */
export async function choosePassword(token: string, password: string) {
  // First, because hashing a password is slow and anyone can call this.
  if (!(await readLink(token))) return null
  const result = await db.execute(sql`
    WITH used AS (DELETE FROM password_links WHERE token_hash = ${hashOf(token)} RETURNING user_id)
    UPDATE portal_users SET password_hash = ${await hashPassword(password)}, must_change_password = false
    FROM used WHERE portal_users.id = used.user_id AND portal_users.released_at IS NULL
    RETURNING portal_users.id
  `)
  const [row] = rowsOf<{ id: number }>(result)
  if (!row) return null
  // Whoever had the account open before this may not be them.
  await db.delete(sessions).where(eq(sessions.userId, row.id))
  await db.delete(passwordLinks).where(eq(passwordLinks.userId, row.id))
  return row.id
}

export const deleteOldPasswordLinks = async () =>
  (await db.delete(passwordLinks).where(lt(passwordLinks.expiresAt, new Date())).returning({ userId: passwordLinks.userId })).length
