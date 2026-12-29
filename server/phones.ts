import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, lt, sql } from 'drizzle-orm'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { codeText } from '../shared/texting.ts'
import { db } from './db.ts'
import { secureCookies, stage } from './host.ts'
import { badRequest, unauthorized } from './http.ts'
import { clientAddress, limit, type Limit } from './rate-limit.ts'
import { phoneCodes, phoneSessions } from './schema.ts'
import { sendSms } from './sms.ts'
import { isOptedOut } from './texting.ts'
import { linkToken } from './tokens.ts'

/** Shows that a phone belongs to whoever is using this browser, with a code we text to it. It isn't an account. */

const COOKIE = 'phone_session'
const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const CODE_MS = 10 * 60 * 1000
const MOST_TRIES = 5

// Someone can type a phone that isn't theirs, so one phone gets only a few codes, whoever asks.
const CODES_PER_PHONE: Limit = { max: 3, minutes: 30 }
const CODES_PER_PHONE_DAY: Limit = { max: 8, minutes: 24 * 60 }
const CODES_PER_ADDRESS: Limit = { max: 30, minutes: 60 }
const TRIES_PER_PHONE: Limit = { max: 20, minutes: 60 }

const hashOf = (id: string) => createHash('sha256').update(id).digest('base64url')
const hashCode = (mobile: string, code: string) =>
  createHmac('sha256', process.env.DATABASE_URL ?? '').update(`phone code\n${mobile}\n${code}`).digest('base64url')

/**
 * Texts a code to a phone, if it's one we may text. It says nothing about whether it did, or anyone could learn
 * who replied STOP. Returns the code only on your own computer, where nothing is sent.
 */
export async function sendCode(c: Context, mobile: string) {
  await limit('phone-code-address', clientAddress(c), CODES_PER_ADDRESS)
  await limit('phone-code', mobile, CODES_PER_PHONE)
  await limit('phone-code-day', mobile, CODES_PER_PHONE_DAY)
  if (await isOptedOut('ward', mobile)) return null
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const row = { codeHash: hashCode(mobile, code), tries: 0, expiresAt: new Date(Date.now() + CODE_MS) }
  await db.insert(phoneCodes).values({ mobile, ...row }).onConflictDoUpdate({ target: phoneCodes.mobile, set: row })
  if (stage() === 'local') return code
  // From the shared Ward number, because a phone isn't tied to a ward.
  const { answer } = await sendSms({ ward: null, group: 'ward', to: mobile, body: codeText(code), key: crypto.randomUUID() })
  if (answer !== 'accepted') console.error(`A phone code was not accepted: ${answer}`)
  return null
}

/** Checks a code and remembers this browser. A code works once. */
export async function checkCode(c: Context, mobile: string, code: string) {
  await limit('phone-code-try', mobile, TRIES_PER_PHONE)
  const wrong = badRequest('That code isn’t right, or it’s too old. Check it, or get a new one.')
  // Counted before it's compared, in one statement, so many guesses at once don't get extra tries.
  const [saved] = await db
    .update(phoneCodes)
    .set({ tries: sql`${phoneCodes.tries} + 1` })
    .where(and(eq(phoneCodes.mobile, mobile), gt(phoneCodes.expiresAt, new Date()), lt(phoneCodes.tries, MOST_TRIES)))
    .returning({ codeHash: phoneCodes.codeHash })
  if (!saved || !timingSafeEqual(Buffer.from(saved.codeHash), Buffer.from(hashCode(mobile, code)))) throw wrong
  const used = await db
    .delete(phoneCodes)
    .where(and(eq(phoneCodes.mobile, mobile), eq(phoneCodes.codeHash, saved.codeHash)))
    .returning({ mobile: phoneCodes.mobile })
  if (used.length === 0) throw wrong

  const id = linkToken()
  const expires = new Date(Date.now() + SESSION_MS)
  await db.insert(phoneSessions).values({ idHash: hashOf(id), mobile, expiresAt: expires })
  setCookie(c, COOKIE, id, { httpOnly: true, sameSite: 'Lax', path: '/', expires, secure: secureCookies() })
}

/** The phone this browser entered a code for, or null. */
export async function phoneOf(c: Context) {
  const id = getCookie(c, COOKIE)
  if (!id) return null
  const [row] = await db
    .select({ mobile: phoneSessions.mobile })
    .from(phoneSessions)
    .where(and(eq(phoneSessions.idHash, hashOf(id)), gt(phoneSessions.expiresAt, new Date())))
  return row?.mobile ?? null
}

export async function mustHavePhone(c: Context) {
  const mobile = await phoneOf(c)
  if (!mobile) throw unauthorized('Enter your phone number first.')
  return mobile
}

export async function forgetPhone(c: Context) {
  const id = getCookie(c, COOKIE)
  if (id) await db.delete(phoneSessions).where(eq(phoneSessions.idHash, hashOf(id)))
  deleteCookie(c, COOKIE, { path: '/' })
}

export async function deleteOldPhones() {
  const now = new Date()
  await db.delete(phoneCodes).where(lt(phoneCodes.expiresAt, now))
  return (await db.delete(phoneSessions).where(lt(phoneSessions.expiresAt, now)).returning({ id: phoneSessions.idHash })).length
}
