import { and, asc, eq, inArray, lt } from 'drizzle-orm'
import { choseWardText, whichWardText, type NumberGroup } from '../shared/texting.ts'
import { db } from './db.ts'
import { textHeld, textQuestions } from './schema.ts'
import { stillIn, wardsOf } from './signups.ts'
import { smsNameOf, type Ward } from './ward.ts'

/**
 * Which ward a text to a shared number is for. It goes by the wards that phone signed up in, never by an imported
 * list or a number a leader typed. When someone is in more than one, we ask, and never guess.
 */

/** How long an answer lasts, and how long a text waits for one. */
const HOURS = 24
const hoursAgo = () => new Date(Date.now() - HOURS * 60 * 60 * 1000)

const isHeld = (group: NumberGroup, mobile: string) => and(eq(textHeld.group, group), eq(textHeld.mobile, mobile))
const isAbout = (group: NumberGroup, mobile: string) => and(eq(textQuestions.group, group), eq(textQuestions.mobile, mobile))

export type Held = Omit<typeof textHeld.$inferSelect, 'group' | 'mobile'>

export type Route =
  | { to: Ward }
  /** They just said which ward. `held` is what they'd texted before that. */
  | { to: Ward; held: Held[]; say: string }
  /** Nobody we know. */
  | { to: null }
  /** Kept until they answer. */
  | { to: null; ask: string }

export async function routeText(group: NumberGroup, mobile: string, text: Held): Promise<Route> {
  const wards = await wardsOf(mobile)
  if (wards.length === 0) return { to: null }
  if (wards.length === 1) return { to: wards[0] }

  const [asked] = await db.select().from(textQuestions).where(isAbout(group, mobile))
  const recent = asked && asked.at > hoursAgo() ? asked : null
  // They may have left one since.
  const [chosen] = recent?.chosen ? await stillIn(mobile, [recent.chosen]) : []
  if (chosen && recent?.answerId !== text.providerId) return { to: chosen }

  const number = /^\s*#?([1-9])[.)]?\s*$/.exec(text.body)?.[1]
  const answer = recent && !recent.chosen && number && text.pictures === 0 ? recent.wardIds[Number(number) - 1] : undefined
  const [ward] = chosen ? [chosen] : answer === undefined ? [] : await stillIn(mobile, [answer])
  if (ward) {
    await db.update(textQuestions).set({ chosen: ward.id, answerId: text.providerId, at: new Date() }).where(isAbout(group, mobile))
    const held = await db.select().from(textHeld).where(isHeld(group, mobile)).orderBy(asc(textHeld.at))
    return { to: ward, held, say: choseWardText(smsNameOf(ward)) }
  }

  await db.insert(textHeld).values({ ...text, group, mobile }).onConflictDoNothing()
  const row = { wardIds: wards.map((w) => w.id), chosen: null, answerId: null, at: new Date() }
  await db.insert(textQuestions).values({ group, mobile, ...row }).onConflictDoUpdate({ target: [textQuestions.group, textQuestions.mobile], set: row })
  return { to: null, ask: whichWardText(wards.map(smsNameOf)) }
}

/** Once they're saved in a ward. Not before, so a crash partway loses nothing. */
export async function doneHolding(texts: Held[]) {
  const ids = texts.map((t) => t.providerId)
  if (ids.length > 0) await db.delete(textHeld).where(inArray(textHeld.providerId, ids))
}

/** Texts nobody said a ward for. We can't show them to anyone, so they go. */
export async function deleteOldHeld() {
  await db.delete(textQuestions).where(lt(textQuestions.at, hoursAgo()))
  return (await db.delete(textHeld).where(lt(textHeld.at, hoursAgo())).returning({ id: textHeld.providerId })).length
}
