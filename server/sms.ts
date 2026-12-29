import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { NUMBER_GROUPS, toMobile, type NumberGroup, type TextingMode } from '../shared/texting.ts'
import { birdKeys, sendWithBird, type Sent } from './bird.ts'
import { db } from './db.ts'
import { stage } from './host.ts'
import { whyPaused } from './pauses.ts'
import { textNumbers } from './schema.ts'

/** Who may really be texted, and which number a text goes from. server/bird.ts talks to Bird. */

const env = (name: string) => process.env[name]?.trim() || null
const isProduction = () => stage() === 'production'

/** LIVE_SMS_ENABLED is off unless it says exactly "test" or "on", so a typo or a forgotten setting texts nobody. */
export function serviceMode(): TextingMode {
  const live = birdKeys() && env('LIVE_SMS_ENABLED')
  if (live === 'on' && isProduction()) return 'on'
  if (live === 'on' || live === 'test') return 'test'
  return isProduction() ? 'off' : 'simulated'
}

/** Whether a ward can text. */
export type Texting = { texting: boolean }
export const textingMode = (ward: Texting): TextingMode => (ward.texting ? serviceMode() : 'off')

/** The real site, while texting is being tried out. Members' records are real, so nothing is pretended: other numbers are refused. */
const isTrial = (ward: Texting) => isProduction() && textingMode(ward) === 'test'

/** Why this number can't be texted while we're testing, or null. */
export const whyNotInTest = (ward: Texting, mobile: string | null) =>
  mobile !== null && isTrial(ward) && !isReal(mobile) ? ('testing' as const) : null

/** Whether this ward's texts to this number are sent, or saved as if they were. */
export const canText = (ward: Texting, mobile: string) => textingMode(ward) !== 'off' && whyNotInTest(ward, mobile) === null

/** Whether the public is offered texts. Not during a test, because most people wouldn't get them. */
export const offersTexts = (ward: Texting) => textingMode(ward) !== 'off' && !isTrial(ward)

/** Whether a text to this number is really sent. canText() says whether the ward may. */
export function isReal(mobile: string) {
  const mode = serviceMode()
  if (mode !== 'test') return mode === 'on'
  return (env('TEXTING_TEST_NUMBERS') ?? '').split(',').some((number) => toMobile(number) === mobile)
}

/** The number a ward texts from for a group: its own if it has one, or the one every ward shares. No ward means the shared one. */
async function numberOf(ward: { id: number } | null, group: NumberGroup) {
  const [row] = await db
    .select({ number: textNumbers.number })
    .from(textNumbers)
    .where(and(eq(textNumbers.group, group), or(ward ? eq(textNumbers.wardId, ward.id) : undefined, isNull(textNumbers.wardId))))
    .orderBy(sql`${textNumbers.wardId} NULLS LAST`)
    .limit(1)
  return row?.number ?? null
}

/** The four numbers a ward's members save, in the usual order. Fewer until they're all bought. */
export async function numbersFor(ward: { id: number }) {
  const all = await Promise.all(NUMBER_GROUPS.map(async (group) => ({ group, number: await numberOf(ward, group) })))
  return all.flatMap(({ group, number }) => (number ? [{ group, number }] : []))
}

/** Which group one of our numbers is for, and whose it is if it isn't shared. Null if it isn't ours. */
export async function ourNumber(number: string) {
  const [row] = await db.select().from(textNumbers).where(eq(textNumbers.number, number))
  return row ?? null
}

/**
 * Really sends a text. This is the only way to Bird, and it checks again that the number may be texted and nothing is paused.
 * `key` names this one try, so asking twice sends once. `about` comes back with each update.
 */
export async function sendSms(text: { ward: { id: number } | null; group: NumberGroup; to: string; body: string; key: string; about?: string }): Promise<Sent> {
  if (!isReal(text.to)) return { answer: 'refused', error: 'stopped' }
  if (await whyPaused(text)) return { answer: 'refused', error: 'paused' }
  const from = await numberOf(text.ward, text.group)
  if (!from) return { answer: 'refused', error: 'no_number' }
  return sendWithBird({ ...text, from })
}
