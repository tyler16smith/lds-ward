import {
  isTurnedOff,
  MAX_SEGMENTS,
  NO_TEXT_REASONS,
  numberForList,
  usualCategory,
  wholeText,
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
  /** Which numbers have texted them. The first text from each asks them to save it. */
  texted: NumberGroup[]
  /** Which numbers told them how to stop in the last month. */
  toldStop: NumberGroup[]
  /** Appointments they have, or had, by type. */
  booked: { typeId: number; at: Date | string }[]
}

/** Which number a list goes from, and what it's about. */
export type Sender = { group: NumberGroup; category: TextCategory }
export const senderOf = (list: { organization: Organization | null; typeId: number | null; category: TextCategory | null }): Sender => ({
  group: numberForList(list.organization, list.typeId),
  // Lists from before leaders chose one have none.
  category: list.category ?? usualCategory(list.organization, list.typeId),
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
export const LINK = '{link}'
const DATE = '{date}'
const TIME = '{time}'
/** What messages saved before there were templates call the link. */
const OLD_LINK = '{booking link}'

/** "Sam" from "Sam Lee" or "Lee, Sam". */
export function firstName(name: string) {
  const [last, rest] = name.split(',')
  return (rest?.trim() || last.trim()).split(/\s+/)[0]
}

const blanks = /\{([^{}]*)\}/g
function blankName(inside: string) {
  const name = `{${inside.trim().replace(/\s+/g, ' ').toLowerCase()}}`
  return name === OLD_LINK ? LINK : name
}
const blanksIn = (body: string) => [...body.matchAll(blanks)].map(([blank, inside]) => ({ blank, name: blankName(inside) }))

export const hasLink = (body: string) => blanksIn(body).some(({ name }) => name === LINK)
export const hasDate = (body: string) => blanksIn(body).some(({ name }) => name === DATE || name === TIME)

/** Blanks we can't fill in, like "{name}". Without this they'd be texted as typed. */
export const unknownBlanks = (body: string) =>
  blanksIn(body).filter(({ name }) => ![FIRST_NAME, LINK, DATE, TIME].includes(name)).map(({ blank }) => blank)

/** Fills in what we know, and leaves the other blanks. A time that isn't set yet takes the "at" before it along. */
export function fillIn(body: string, known: { name?: string; link?: string; date?: string; time?: string | null }) {
  const text = known.time === null ? body.replace(/ at \{\s*time\s*\}/gi, '').replace(/\{\s*time\s*\}/gi, 'time to be decided') : body
  return text.replace(blanks, (blank, inside: string) => {
    const which = blankName(inside)
    if (which === FIRST_NAME && known.name !== undefined) return firstName(known.name)
    const value = which === LINK ? known.link : which === DATE ? known.date : which === TIME ? known.time : null
    return value ?? blank
  })
}

/** What one person's phone will show, including who it's from and the words added to a first text. */
export const previewFor = (
  body: string,
  person: Pick<Person, 'name' | 'texted' | 'toldStop'>,
  { link, ...about }: { smsName: string; group: NumberGroup; link: string; author: string | null },
) =>
  wholeText(fillIn(body, { name: person.name, link }), {
    ...about,
    first: !person.texted.includes(about.group),
    toldStop: person.toldStop.includes(about.group),
  })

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

/** A short link on the real site, like https://ldsward.app/s/ and 11 characters. */
const LINK_LENGTH = 33

/** Any longer, and a leader's message costs too much and is easy to skip. Null if it's fine. */
export function whyTooLong(body: string, about: { smsName: string; group: NumberGroup; author: string | null }) {
  const { texts } = measure(wholeText(fillIn(body, { name: 'Christopher', link: 'x'.repeat(LINK_LENGTH) }), { ...about, first: false, toldStop: true }))
  return texts > MAX_SEGMENTS ? `This is ${texts} texts long. Shorten it to fit in ${MAX_SEGMENTS}.` : null
}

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
