import {
  firstText,
  isTurnedOff,
  NO_TEXT_REASONS,
  numberForList,
  ORGANIZATION_LABELS,
  signedText,
  usualCategory,
  type Gender,
  type NoTextReason,
  type NumberGroup,
  type Organization,
  type TextCategory,
  type TurnedOff,
} from './texting.ts'
import { addDays, addMonths, wardTime, weekday } from './time.ts'

/** Texting a list: who is on it, what each person's text says, and when it may go. */

// When

export const LIST_HOURS = 'Lists go out between 9:00 AM and 8:00 PM Mountain Time.'

/** Replies to one person can go any time. A list can't. */
export function canSendList(now = new Date()) {
  const time = wardTime(now)
  return time >= '09:00' && time < '20:00'
}

/** How long a booking link in a text works. */
export const INVITE_DAYS = 60

// Who

export type Person = TurnedOff & {
  id: number
  name: string
  gender: Gender | null
  organization: Organization | null
  /** Why we can't text them about anything, or null if we can. blockedFrom() also counts what they turned off. */
  blocked: NoTextReason | null
  /** Whether the ward has texted them before. The first text says who we are and how to stop. */
  textedBefore: boolean
  /** Appointments they have, or had, by type. */
  booked: { typeId: number; at: Date | string }[]
}

/** Which number a list goes from, and what it's about. */
export type Sender = { group: NumberGroup; category: TextCategory }
export const usualSender = (organization: Organization | null, typeId: number | null): Sender => ({
  group: numberForList(organization, typeId),
  category: usualCategory(organization, typeId),
})

/** Why someone can't get this list, or null if they can. */
export const blockedFrom = (person: Pick<Person, 'blocked'> & TurnedOff, { group, category }: Sender): NoTextReason | null =>
  person.blocked ?? (isTurnedOff(person, group, category) ? 'turned_off' : null)

/** Whether someone has an appointment of this type on or after an instant. */
export const hasBooked = (person: Pick<Person, 'booked'>, typeId: number, since: Date) =>
  person.booked.some((b) => b.typeId === typeId && new Date(b.at) >= since)

export type Group = { id: number; memberIds: number[] }

/** Whether someone is in the group a list is for: "all", "picked", "man", "woman", a presidency, or "group:3". */
export function inGroup(person: Pick<Person, 'id' | 'gender' | 'organization'>, who: string, groups: Group[]) {
  if (who === 'all' || who === 'picked') return true
  if (who === 'man' || who === 'woman') return person.gender === who
  if (who.startsWith('group:')) return groups.some((g) => `group:${g.id}` === who && g.memberIds.includes(person.id))
  return person.organization === who
}

/** `changed` is who was added when picking names, and who was left out of any other group. */
export const isChosen = (id: number, who: string, changed: Set<number>) => changed.has(id) === (who === 'picked')

// Repeating

export const REPEAT_MONTHS = [1, 2, 3, 4, 6, 12] as const
export type RepeatMonths = (typeof REPEAT_MONTHS)[number]

/** Who gets a repeating list, saved as a rule because the ward changes in between. */
export type RepeatRule = {
  who: string
  changed: number[]
  /** Leaves out anyone who booked this type in the `withinDays` days before, or who has one coming up. */
  notBooked: number | null
  withinDays: number
}

/** Which of its weekday in the month a repeating list goes out on: 1 to 4, or LAST_WEEK. */
export const LAST_WEEK = 5

/** The first (or second, or last) Sunday (0) or other weekday of a date's month. */
function inMonth(iso: string, day: number, week: number) {
  const first = `${iso.slice(0, 7)}-01`
  const date = addDays(first, ((day - weekday(first) + 7) % 7) + (week - 1) * 7)
  // Some months have only four, and then the last is the fourth.
  return date.slice(0, 7) === iso.slice(0, 7) ? date : addDays(date, -7)
}

/** Like inMonth(), in a later month if that day isn't after today. */
export function upcomingInMonth(iso: string, day: number, week: number, today: string) {
  let month = iso
  while (inMonth(month, day, week) <= today) month = addMonths(`${month.slice(0, 7)}-01`, 1)
  return inMonth(month, day, week)
}

/** Which one of its weekday a date is. The fourth can also be the last, so it stays the last if it `was`. */
export function weekOf(iso: string, was: number | null = null) {
  const week = Math.ceil(Number(iso.slice(8)) / 7)
  return was === LAST_WEEK && inMonth(iso, weekday(iso), LAST_WEEK) === iso ? LAST_WEEK : week
}

/**
 * The first date after `after` that's a whole number of repeats from the start. With a `week`, it's that one of the
 * start's weekday, like the first Sunday. Without, it's the same day of the month.
 */
export function nextRepeat(startsOn: string, months: number, week: number | null, after: string) {
  const at = (times: number) =>
    week === null
      ? addMonths(startsOn, months * times)
      : inMonth(addMonths(startsOn, months * times), weekday(startsOn), week)
  let times = 1
  while (at(times) <= after) times++
  return at(times)
}

/**
 * The date later ones are counted from, once someone chooses the next one. It stays `from` if the next one is a whole
 * number of repeats after it, so the 31st stays the 31st after a shorter month.
 */
export const repeatStart = (from: string, months: number, week: number | null, nextOn: string) =>
  week === null && nextRepeat(from, months, null, addDays(nextOn, -1)) === nextOn ? from : nextOn

/** Why a repeating list can't go out next on this date, or null if it can. */
export function whyNotNextOn(nextOn: string, week: number | null, today: string) {
  if (!nextOn) return 'Choose when the next one goes out.'
  if (nextOn <= today) return 'The next one has to be after today.'
  if (nextOn > addMonths(today, 24)) return 'The next one has to be in the next two years.'
  if (week !== null && inMonth(nextOn, weekday(nextOn), week) !== nextOn) return 'The next one isn’t on the day it repeats.'
  return null
}

/** Who a repeating list goes to right now. Someone who already has the appointment coming up doesn't need the link. */
export function whoGetsRepeat(people: Person[], groups: Group[], rule: RepeatRule, typeId: number | null, sender: Sender, now = new Date()) {
  const changed = new Set(rule.changed)
  const since = new Date(now.getTime() - rule.withinDays * 24 * 60 * 60 * 1000)
  return people.filter(
    (p) =>
      !blockedFrom(p, sender) &&
      inGroup(p, rule.who, groups) &&
      isChosen(p.id, rule.who, changed) &&
      !(rule.notBooked !== null && hasBooked(p, rule.notBooked, since)) &&
      !(typeId !== null && hasBooked(p, typeId, now)),
  )
}

/** How long a list that went out by itself keeps trying anyone it didn't reach, a day at a time. */
export const RETRY_DAYS = 3
export const retriesSince = (now = new Date()) => new Date(now.getTime() - RETRY_DAYS * 24 * 60 * 60 * 1000)

/** Names are compared loosely, because home evening groups are typed by hand. */
export const sameName = (a: string, b: string) => plainName(a) === plainName(b)
const plainName = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()

// What

export const FIRST_NAME = '{first name}'
export const BOOKING_LINK = '{booking link}'

/** How the message for each appointment type starts, by slug. Phones show texts on their lock screens, so these never say what it's for. */
const OPENERS: Record<string, string> = {
  bishop: 'the bishop would like to meet with you.',
  tr_renewal: "it's time to meet with a member of the bishopric.",
  living_ordinance: 'the bishopric would like to meet with you.',
  endorsement: "it's time for a short visit with a member of the bishopric.",
  tithing: 'the bishopric is meeting with each member of the ward.',
  ministering: "a ward leader would like to visit with you and hear how you're doing.",
}

/** The message to start from for an appointment type. A presidency always speaks for itself. */
export function templateFor(slug: string, presidency: Organization | null) {
  const opener = presidency
    ? `it's time to meet with a member of the ${ORGANIZATION_LABELS[presidency]} presidency.`
    : (OPENERS[slug] ?? "it's time to meet with a ward leader.")
  return `Hi ${FIRST_NAME}, ${opener} Choose a time here: ${BOOKING_LINK}`
}

/** "Sam" from "Sam Lee" or "Lee, Sam". */
export function firstName(name: string) {
  const [last, rest] = name.split(',')
  return (rest?.trim() || last.trim()).split(/\s+/)[0]
}

const blanks = /\{([^{}]*)\}/g
const blankName = (inside: string) => `{${inside.trim().replace(/\s+/g, ' ').toLowerCase()}}`

export const hasBookingLink = (body: string) => [...body.matchAll(blanks)].some(([, inside]) => blankName(inside) === BOOKING_LINK)

/** Blanks we can't fill in, like "{name}". Without this they'd be texted as typed. */
export const unknownBlanks = (body: string) =>
  [...body.matchAll(blanks)].filter(([, inside]) => ![FIRST_NAME, BOOKING_LINK].includes(blankName(inside))).map(([blank]) => blank)

/** One person's version of a message. */
export const fillIn = (body: string, { name, link }: { name: string; link: string }) =>
  body.replace(blanks, (blank, inside: string) => {
    const which = blankName(inside)
    return which === FIRST_NAME ? firstName(name) : which === BOOKING_LINK ? link : blank
  })

/** What one person's phone will show, including who it's from and the words added to a first text. */
export const previewFor = (body: string, person: Pick<Person, 'name' | 'textedBefore'>, about: { wardName: string; group: NumberGroup; link: string }) => {
  const filled = fillIn(body, { name: person.name, link: about.link })
  return person.textedBefore ? signedText(about.group, filled) : firstText(about.wardName, about.group, filled)
}

// The characters phones can send 160 at a time. Any other character drops that to 70.
const BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
)
// These take the room of two.
const DOUBLE = new Set('^{}\\[~]|€')

/** How many texts a message is billed as, and the characters that make it cost more. */
export function measure(text: string) {
  const characters = [...text]
  const unusual = [...new Set(characters.filter((c) => !BASIC.has(c) && !DOUBLE.has(c)))]
  const length =
    unusual.length > 0 ? text.length : characters.reduce((total, c) => total + (DOUBLE.has(c) ? 2 : 1), 0)
  const [one, many] = unusual.length > 0 ? [70, 67] : [160, 153]
  return { length, unusual, texts: length <= one ? 1 : Math.ceil(length / many) }
}

const PLAIN: [RegExp, string][] = [
  [/[\u2018\u2019\u201a\u2032]/g, "'"],
  [/[\u201c\u201d\u201e\u2033]/g, '"'],
  [/[\u2013\u2014\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/[\u00a0\u202f\u2009]/g, ' '],
]

/** Swaps curly quotes, long dashes and the like for the plain ones that fit in a normal text. */
export const plainPunctuation = (text: string) => PLAIN.reduce((out, [fancy, plain]) => out.replace(fancy, plain), text)

// Results

/** Why someone on a list didn't get a text. */
export type SkipReason = NoTextReason | 'stopped'
export const SKIP_REASONS: Record<SkipReason, string> = { ...NO_TEXT_REASONS, stopped: 'The list was stopped first' }

/** What happened to one person's text. */
export type Outcome = 'waiting' | 'sending' | 'sent' | 'delivered' | 'failed' | 'unknown' | 'skipped'

export type Result = { outcome: Outcome; replied: boolean; booked: boolean }

/** Whether the text went out, as far as we know. */
export const wentOut = ({ outcome }: Result) => outcome === 'sent' || outcome === 'delivered'

/** They got it, and haven't booked or texted back. */
export const noAnswer = (result: Result) => wentOut(result) && !result.replied && !result.booked
