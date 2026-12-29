import { bookedText, cancelledText, movedText, reminderText } from '../../shared/appointmentTexts.ts'
import type { Api, ApiKey, Json, OutreachDirectory, OutreachSummary } from '../../shared/contract.ts'
import {
  canSendList,
  fillIn,
  firstName,
  hasBooked,
  LIST_HOURS,
  nextRepeat,
  repeatStart,
  senderOf,
  whoGetsRepeat,
  whyNotNextOn,
  type Outcome,
  type Person,
  type RepeatMonths,
  type RepeatRule,
  type SkipReason,
} from '../../shared/outreach.ts'
import { DAYS_AHEAD, openTimes, type LeaderSchedule } from '../../shared/schedule.ts'
import { templateOf, type Used } from '../../shared/templates.ts'
import { numberForList, organizationFor, remindersFor, NUMBER_GROUPS, STOP_LINE, wholeText, type Gender, type NumberGroup, type NoTextReason, type Reminder, type TextCategory } from '../../shared/texting.ts'
import { addDays, wardInstant, wardToday } from '../../shared/time.ts'
import { ApiError } from './apiError.ts'
import type { Request } from './apiTypes.ts'
import type { Pretend } from './pretend.ts'

/**
 * The made-up ward behind /demo. It answers the few endpoints the demo's screens call, in the browser, so nothing is
 * saved and nobody is texted. Open times, who can be texted and what texts say come from shared/, the same as the server's.
 */

export const DEMO_WARD = { name: 'Sample Ward', slug: 'sample-ward' }
/** The leader using the left side. */
export const DEMO_LEADER = 'David Hale'
/** What the first message is for. */
export const DEMO_TYPE = 'tithing'

const TOKEN_LENGTH = 11

const types = [
  { id: 1, slug: DEMO_TYPE, name: 'Tithing settlement', description: 'A short visit with a member of the bishopric.', minutes: 15, leaderIds: [1, 2, 3] },
  { id: 2, slug: 'bishop', name: 'Meet with the bishop', description: null, minutes: 30, leaderIds: [1] },
  { id: 3, slug: 'tr_renewal', name: 'Temple recommend', description: 'For renewing a recommend.', minutes: 15, leaderIds: [2, 3] },
  { id: 4, slug: 'ministering', name: 'Ministering interview', description: 'Talk about your ministering assignment.', minutes: 15, leaderIds: [2, 3] },
]

const hours = (...days: [weekday: number, starts: string, ends: string][]) =>
  days.map(([weekday, starts, ends]) => ({ weekday, starts, ends }))
const leaders = [
  { id: 1, name: 'Bishop Hale', calling: 'Bishop', hours: hours([0, '13:00', '16:00'], [3, '18:30', '20:00']) },
  { id: 2, name: 'Brother Ellis', calling: 'First Counselor', hours: hours([0, '12:00', '15:00'], [2, '18:30', '20:00']) },
  { id: 3, name: 'Brother Ortega', calling: 'Second Counselor', hours: hours([0, '14:00', '17:00'], [4, '18:30', '20:00']) },
]

// Every name is made up. The phone starts as the first one's, who is also first on the list, so a leader sees them book.
const names: [name: string, gender: Gender, blocked?: NoTextReason][] = [
  ['Abby Carter', 'woman'],
  ['Adam Webb', 'man'],
  ['Ben Okafor', 'man'],
  ['Caleb Moss', 'man'],
  ['Chloe Reyes', 'woman'],
  [DEMO_LEADER, 'man'],
  ['Elena Petrov', 'woman'],
  ['Emma Lindqvist', 'woman'],
  ['Ethan Boyd', 'man'],
  ['Grace Tanaka', 'woman'],
  ['Hannah Doyle', 'woman'],
  ['Isaac Flynn', 'man'],
  ['Jonah Pike', 'man'],
  ['Kate Moreau', 'woman'],
  ['Leo Marsh', 'man'],
  ['Lucy Tran', 'woman'],
  ['Marcus Bell', 'man'],
  ['Mia Novak', 'woman'],
  ['Noah Castillo', 'man'],
  ['Olivia Finch', 'woman'],
  ['Owen Hart', 'man'],
  ['Priya Nair', 'woman'],
  ['Ruth Ames', 'woman'],
  ['Tyson Blake', 'man', 'no_consent'],
  ['Vera Stone', 'woman', 'no_number'],
]
const members = names
  .map(([name, gender, blocked], i) => ({ id: i + 1, name, gender, organization: organizationFor(gender), blocked: blocked ?? null, offGroups: [], offCategories: [] }))
  .sort((a, b) => a.name.localeCompare(b.name))

const replies = ['Thanks! I’ll look at my calendar tonight.', 'We’re out of town this week. Is next Sunday ok?']

export type DemoText = { id: number; fromWard: boolean; group: NumberGroup; body: string; at: Date }

type Appointment = {
  token: string
  memberId: number
  typeId: number
  leaderId: number
  leaderName: string
  startsAt: Date
  endsAt: Date
  status: 'booked' | 'cancelled'
  textsOk: boolean
}
type Row = { id: number; memberId: number; token: string; outcome: Outcome; skipReason: SkipReason | null; replied: boolean }
/** What the message started from. */
type Started = ReturnType<typeof startedFrom>
type List = Started & { id: number; requestKey: string; body: string; typeId: number | null; audience: string; createdAt: Date; rows: Row[]; answered: boolean; linksOff: boolean }
type Repeat = Started & { id: number; body: string; typeId: number | null; audience: string; months: RepeatMonths; week: number | null; startsOn: string; nextOn: string; rule: RepeatRule }

/** Where someone is in the demo, which decides the hint they see. */
export type DemoStep = 'send' | 'open' | 'book' | 'booked' | 'reminded' | 'done'

export type DemoState = {
  /** Whose phone is on the right. */
  owner: { id: number; firstName: string }
  /** What's on their phone, oldest first. */
  texts: DemoText[]
  step: DemoStep
  /** How many lists were sent. */
  lists: number
  /** How many times the clock skipped ahead. */
  skips: number
  /** The next reminder they'll get, if they agreed to them. */
  reminder: Reminder['reminder'] | null
}

type Answers = { [K in ApiKey]?: (request: Request<K>) => Json<Api[K]['res']> | Promise<Json<Api[K]['res']>> }

export type DemoWard = Pretend & {
  /** The same object until something changes. */
  state: () => DemoState
  /** Moves the clock to the phone's next reminder, which then arrives. */
  skipToReminder: () => void
  /** The page a text's short link opens. The real site redirects. */
  pageFor: (url: string) => string
}

const ok = { ok: true } as const
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const typeById = (id: number | null) => types.find((t) => t.id === id)

/** The same check as the server's prepare(). The demo has no events, so there are no dates to fill in. */
function startedFrom(template: Used['template'] | null | undefined, body: string, category: TextCategory | null = null): Pick<Json<OutreachSummary>, 'template' | 'edited' | 'category'> {
  return template
    ? { template, edited: body !== templateOf(template).body, category: category ?? templateOf(template).category }
    : { template: null, edited: null, category }
}

function found<T>(row: T | undefined, message: string): T {
  if (row === undefined) throw new ApiError(message, 404)
  return row
}

export function createDemoWard({ origin }: { origin: string }): DemoWard {
  const opened = Date.now()
  // Lists only go out in the daytime, so it's always morning when the demo starts.
  const morning = wardInstant(wardToday(), '10:04').getTime()
  let skipped = 0
  const now = () => new Date(morning + (Date.now() - opened) + skipped)

  let lastId = 0
  const nextId = () => ++lastId
  const newToken = () => crypto.randomUUID().replaceAll('-', '').slice(0, TOKEN_LENGTH)

  const texts = new Map<number, DemoText[]>()
  const appointments: Appointment[] = []
  const lists: List[] = []
  const repeats: Repeat[] = []
  const openedLinks = new Set<number>()
  let ownerId = members.find((m) => m.name === names[0][0])!.id
  let skips = 0
  let reminded = false

  // Changes

  const listeners = new Set<() => void>()
  let state: DemoState | null = null
  function changed() {
    state = null
    for (const listener of listeners) listener()
  }

  /** Short addresses, and the pages they open. */
  const shortLinks = new Map<string, string>()
  function shorten(path: string) {
    const known = [...shortLinks].find(([, page]) => page === path)?.[0]
    const token = known ?? newToken()
    shortLinks.set(token, path)
    return `${origin}/s/${token}`
  }

  const textsOf = (memberId: number) => texts.get(memberId) ?? []
  const about = (memberId: number, group: NumberGroup) => {
    const before = textsOf(memberId).filter((t) => t.fromWard && t.group === group)
    return { first: before.length === 0, toldStop: before.some((t) => t.body.includes(STOP_LINE)) }
  }
  function addText(memberId: number, body: string, { fromWard = true, author = null, group = 'executive_secretary' }: { fromWard?: boolean; author?: string | null; group?: NumberGroup } = {}) {
    const before = textsOf(memberId)
    const text = fromWard ? wholeText(body, { smsName: DEMO_WARD.name, group, author, ...about(memberId, group) }) : body
    texts.set(memberId, [...before, { id: nextId(), fromWard, group, body: text, at: now() }])
    changed()
  }
  /** A moment later, the way a real one arrives. */
  const textSoon = (memberId: number, body: string, from: { author?: string | null; group?: NumberGroup } = {}) =>
    void setTimeout(() => addText(memberId, body, from), 1200)

  // Reading

  const bookingsOf = (memberId: number) =>
    appointments.filter((a) => a.memberId === memberId && a.status === 'booked').map((a) => ({ typeId: a.typeId, at: a.startsAt.toISOString() }))
  const people = (): Json<Person>[] =>
    members.map((m) => {
      const numbers = NUMBER_GROUPS.map((group) => ({ group, ...about(m.id, group) }))
      const those = (which: typeof numbers) => which.map((n) => n.group)
      return { ...m, texted: those(numbers.filter((n) => !n.first)), toldStop: those(numbers.filter((n) => n.toldStop)), booked: bookingsOf(m.id) }
    })
  const hasBookedFrom = (list: List, memberId: number) =>
    list.typeId !== null && hasBooked({ booked: bookingsOf(memberId) }, list.typeId, list.createdAt)
  const waiting = (list: List) => list.rows.filter((r) => r.outcome === 'waiting')

  const summary = ({ id, body, typeId, audience, createdAt, template, edited, category, linksOff }: List) => ({
    ...{ id, body, typeId, audience, template, edited, category, page: null, linksOff },
    createdAt: createdAt.toISOString(),
    typeName: typeById(typeId)?.name ?? null,
    authorName: DEMO_LEADER,
    automatic: false,
  })
  const listById = (id: number) => found(lists.find((l) => l.id === id), 'That list no longer exists.')
  const directory = (): Json<OutreachDirectory> => ({
    mode: 'on',
    smsName: DEMO_WARD.name,
    author: DEMO_LEADER,
    freeform: true,
    linkStart: `${origin}/s/`,
    tokenLength: TOKEN_LENGTH,
    people: people(),
    types: types.map(({ id, slug, name }) => ({ id, slug, name })),
    events: [],
    groups: [],
  })
  const dateAfter = (r: Repeat) => nextRepeat(r.startsOn, r.months, r.week, r.nextOn)

  function timesFor(typeId: number, ignore?: Appointment) {
    const type = typeById(typeId)!
    const schedules = leaders
      .filter((l) => type.leaderIds.includes(l.id))
      .map((l): LeaderSchedule => ({
        id: l.id,
        breakMinutes: 0,
        hours: l.hours,
        changes: [],
        busy: appointments.filter((a) => a.leaderId === l.id && a.status === 'booked' && a !== ignore),
        away: [],
      }))
    const today = wardToday(now())
    return openTimes({ length: type.minutes, leaders: schedules, from: today, to: addDays(today, DAYS_AHEAD), now: now() })
  }

  /** The invitation a booking link is for. */
  function invited(token: string) {
    for (const list of lists.filter((l) => !l.linksOff)) {
      const row = list.rows.find((r) => r.token === token)
      const type = typeById(list.typeId)
      if (row && type) return { list, row, type, member: members.find((m) => m.id === row.memberId)! }
    }
    throw new ApiError('This link has stopped working.', 404)
  }
  const managed = (token: string) => found(appointments.find((a) => a.token === token), 'We couldn’t find that appointment. Check that you have the whole link.')

  // Appointments

  const details = (a: Appointment) => shorten(`/appt/change#${a.token}`)

  function freeTime(typeId: number, startsAt: string, leaderId?: number | null, ignore?: Appointment) {
    const time = timesFor(typeId, ignore).find((t) => t.startsAt.toISOString() === startsAt && (!leaderId || t.leaderId === leaderId))
    if (!time) throw new ApiError('Someone just took that time. Choose another.', 409)
    return { ...time, leaderName: leaders.find((l) => l.id === time.leaderId)!.name }
  }

  function book(memberId: number, typeId: number, time: ReturnType<typeof freeTime>, textsOk: boolean) {
    const appointment: Appointment = { token: newToken(), memberId, typeId, ...time, status: 'booked', textsOk }
    appointments.push(appointment)
    if (textsOk) textSoon(memberId, bookedText(appointment.startsAt, details(appointment)).body)
    changed()
    return appointment
  }

  // Lists

  /** Some of the others book or reply by themselves, so a leader sees a list fill in. */
  function othersAnswer(list: List) {
    if (list.answered) return
    list.answered = true
    const others = list.rows.filter((r) => r.memberId !== ownerId && r.outcome !== 'skipped')
    const answers = others.flatMap((row, i) => (i % 5 === 3 ? [{ row, reply: true }] : i % 5 < 2 ? [{ row, reply: false }] : []))
    let said = 0
    answers.forEach(({ row, reply }, i) =>
      setTimeout(() => {
        if (reply && said < replies.length) {
          row.replied = true
          addText(row.memberId, replies[said++], { fromWard: false })
        } else if (!reply && list.typeId !== null && !hasBookedFrom(list, row.memberId)) {
          // From the far end, so nobody takes a time that's on the phone right now.
          const time = timesFor(list.typeId).at(-1)
          if (time) book(row.memberId, list.typeId, freeTime(list.typeId, time.startsAt.toISOString(), time.leaderId), false)
        }
      }, 5000 + i * 2500),
    )
  }

  const answers: Answers = {
    'GET /api/portal/outreach': () => ({
      mode: 'on',
      lists: lists
        .map((list) => ({
          ...summary(list),
          people: list.rows.length,
          waiting: waiting(list).length,
          booked: list.rows.filter((r) => hasBookedFrom(list, r.memberId)).length,
        }))
        .reverse(),
      repeats: repeats.map((r) => ({
        ...{ id: r.id, body: r.body, audience: r.audience, months: r.months, week: r.week, startsOn: r.startsOn, nextOn: r.nextOn, template: r.template },
        typeName: typeById(r.typeId)?.name ?? null,
        typeSlug: typeById(r.typeId)?.slug ?? null,
        authorName: DEMO_LEADER,
        afterNext: dateAfter(r),
        people: whoGetsRepeat(people(), [], r.rule, r.typeId, senderOf({ organization: null, ...r }), now()).length,
      })),
    }),

    'GET /api/portal/outreach/people': directory,

    'GET /api/portal/outreach/:id': ({ id }) => {
      const list = listById(id)
      return {
        ...summary(list),
        mode: 'on',
        recipients: list.rows.map(({ token: _token, ...row }) => ({
          ...row,
          name: members.find((m) => m.id === row.memberId)!.name,
          error: null,
          simulated: false,
          // The demo has no inbox to open.
          threadId: null,
          booked: hasBookedFrom(list, row.memberId),
        })),
      }
    },

    'POST /api/portal/outreach': ({ body: { requestKey, body, typeId, audience, memberIds, repeat, ...message } }) => {
      if (!canSendList(now())) throw new ApiError(LIST_HOURS, 409)
      const same = lists.find((l) => l.requestKey === requestKey)
      if (same) return { id: same.id }
      const badDate = repeat && whyNotNextOn(repeat.nextOn, repeat.week, wardToday(now()))
      if (badDate) throw new ApiError(badDate, 400)
      const chosen = members.filter((m) => !m.blocked && memberIds.includes(m.id))
      if (chosen.length === 0) throw new ApiError('Choose who to text.', 400)
      const rows = chosen.map((m): Row => ({ id: nextId(), memberId: m.id, token: newToken(), outcome: 'waiting', skipReason: null, replied: false }))
      const started = startedFrom(message.template, body, message.category)
      const list: List = { id: nextId(), ...started, requestKey, body, typeId: typeId ?? null, audience, createdAt: now(), rows, answered: false, linksOff: false }
      lists.push(list)
      if (repeat) {
        const { months, week, nextOn, audience, who, changed, notBooked, withinDays } = repeat
        repeats.push({
          ...started,
          ...{ id: nextId(), body, typeId: list.typeId, audience, months, week, startsOn: repeatStart(wardToday(now()), months, week, nextOn), nextOn },
          rule: { who, changed, notBooked: notBooked ?? null, withinDays },
        })
      }
      // The phone always belongs to someone who gets the newest list.
      if (!chosen.some((m) => m.id === ownerId)) ownerId = chosen[0].id
      changed()
      return { id: list.id }
    },

    'POST /api/portal/outreach/test': ({ body: { body, typeId, memberId, template } }) => {
      const member = found(members.find((m) => m.id === memberId && !m.blocked), 'That member no longer exists.')
      const type = typeById(typeId ?? null)
      textSoon(member.id, fillIn(body, { name: member.name, link: shorten(type ? `/appt?type=${type.slug}` : '/') }), {
        group: numberForList(null, type?.id ?? null),
        author: startedFrom(template, body).edited === false ? null : DEMO_LEADER,
      })
      return ok
    },

    'POST /api/portal/outreach/:id/continue': async ({ id }) => {
      const list = listById(id)
      // The phone on the right goes first, so nobody waits for it.
      const next = waiting(list)
        .sort((a, b) => Number(b.memberId === ownerId) - Number(a.memberId === ownerId))
        .slice(0, 3)
      for (const row of next) {
        await wait(200)
        if (row.outcome !== 'waiting') continue
        row.outcome = 'sent'
        const { name } = members.find((m) => m.id === row.memberId)!
        addText(row.memberId, fillIn(list.body, { name, link: shorten(list.typeId === null ? '/' : `/b/${row.token}`) }), {
          group: numberForList(null, list.typeId),
          author: list.edited === false ? null : DEMO_LEADER,
        })
        setTimeout(() => {
          row.outcome = 'delivered'
          changed()
        }, 1500)
      }
      const left = waiting(list).length
      if (left === 0) othersAnswer(list)
      return { waiting: left, trouble: false }
    },

    'POST /api/portal/outreach/:id/stop': ({ id }) => {
      const list = listById(id)
      for (const row of waiting(list)) Object.assign(row, { outcome: 'skipped', skipReason: 'stopped' })
      othersAnswer(list)
      changed()
      return ok
    },

    'DELETE /api/portal/outreach/:id/links': ({ id }) => {
      listById(id).linksOff = true
      changed()
      return ok
    },

    'POST /api/portal/outreach/repeats/:id/skip': ({ id }) => {
      const repeat = found(repeats.find((r) => r.id === id), 'That list doesn’t repeat anymore.')
      repeat.nextOn = dateAfter(repeat)
      return ok
    },

    'GET /api/portal/outreach/repeats/:id': ({ id }) => {
      const { audience: _audience, ...repeat } = found(repeats.find((r) => r.id === id), 'That list doesn’t repeat anymore.')
      return { repeat: { ...repeat, page: null, organization: null }, directory: directory() }
    },

    'PUT /api/portal/outreach/repeats/:id': ({ id, body: input }) => {
      const repeat = found(repeats.find((r) => r.id === id), 'That list doesn’t repeat anymore.')
      const { body, typeId, audience, who, changed, notBooked, withinDays, months, week, nextOn } = input
      const badDate = whyNotNextOn(nextOn, week, wardToday(now()))
      if (badDate) throw new ApiError(badDate, 400)
      Object.assign(repeat, {
        ...startedFrom(input.template, body, input.category),
        ...{ body, typeId: typeId ?? null, audience, months, week, nextOn },
        rule: { who, changed, notBooked, withinDays },
        startsOn: repeatStart(repeat.startsOn, months, week, nextOn),
      })
      return ok
    },

    'DELETE /api/portal/outreach/repeats/:id': ({ id }) => {
      repeats.splice(0, repeats.length, ...repeats.filter((r) => r.id !== id))
      return ok
    },

    'GET /api/appointments/slots': ({ query }) => {
      const all = types.map(({ leaderIds: _leaderIds, ...type }) => ({ ...type, wardId: 0, listed: true }))
      const type = all.find((t) => t.slug === query.type) ?? all[0]
      const { leaderIds } = typeById(type.id)!
      return {
        types: all,
        type,
        leaders: leaders.filter((l) => leaderIds.includes(l.id)).map(({ id, name, calling }) => ({ id, name, calling })),
        times: timesFor(type.id).map((t) => ({ ...t, startsAt: t.startsAt.toISOString(), endsAt: t.endsAt.toISOString() })),
        texts: true,
      }
    },

    'GET /api/invite/:token': ({ token }) => {
      const { list, row, type, member } = invited(token)
      if (!openedLinks.has(row.id)) {
        openedLinks.add(row.id)
        changed()
      }
      const { slug, name, description, minutes } = type
      return { firstName: firstName(member.name), type: { slug, name, description, minutes }, booked: hasBookedFrom(list, member.id) }
    },

    'POST /api/invite/:token': ({ token, body }) => {
      const { list, type, member } = invited(token)
      if (hasBookedFrom(list, member.id)) throw new ApiError('You’ve already booked this.', 409)
      const { token: manageToken, leaderName, startsAt } = book(
        member.id,
        type.id,
        freeTime(type.id, String(body.startsAt), body.leaderId),
        // The demo's lists only go to people who agreed to texts.
        true,
      )
      return { manageToken, leaderName, startsAt: startsAt.toISOString(), texted: true }
    },

    'GET /api/appointments/manage/:token': ({ token }) => {
      const { leaderName, startsAt, endsAt, status, typeId } = managed(token)
      const type = typeById(typeId)!
      return { leaderName, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), status, typeName: type.name, typeSlug: type.slug }
    },

    'PUT /api/appointments/manage/:token': ({ token, body }) => {
      const appointment = managed(token)
      Object.assign(appointment, freeTime(appointment.typeId, String(body.startsAt), body.leaderId, appointment))
      reminded = false
      if (appointment.textsOk) textSoon(appointment.memberId, movedText(appointment.startsAt, details(appointment)).body)
      changed()
      return ok
    },

    'DELETE /api/appointments/manage/:token': ({ token }) => {
      const appointment = managed(token)
      appointment.status = 'cancelled'
      reminded = false
      if (appointment.textsOk) textSoon(appointment.memberId, cancelledText(appointment.startsAt, shorten('/appt')).body)
      changed()
      return ok
    },
  }

  // The demo itself

  const ownersNext = () => appointments.find((a) => a.memberId === ownerId && a.status === 'booked' && a.startsAt > now())

  function nextReminder() {
    const appointment = ownersNext()
    if (!appointment?.textsOk || reminded) return null
    const reminder = remindersFor(appointment.startsAt, now()).sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime())[0]
    return reminder ? { appointment, ...reminder } : null
  }

  function step(): DemoStep {
    const list = lists.at(-1)
    if (!list) return 'send'
    // Without a link there's nothing to book, so there's nothing more to show.
    if (lists.length > 1 || list.typeId === null) return 'done'
    if (reminded) return 'reminded'
    const row = list.rows.find((r) => r.memberId === ownerId)!
    if (hasBookedFrom(list, ownerId)) return 'booked'
    return openedLinks.has(row.id) ? 'book' : 'open'
  }

  return {
    now,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    async answer(key, request) {
      const answer = answers[key] as ((request: object) => unknown) | undefined
      if (!answer) throw new ApiError('This isn’t part of the demo.', 404)
      return answer(request)
    },
    state: () =>
      (state ??= {
        owner: { id: ownerId, firstName: firstName(members.find((m) => m.id === ownerId)!.name) },
        texts: textsOf(ownerId),
        step: step(),
        lists: lists.length,
        skips,
        reminder: nextReminder()?.reminder ?? null,
      }),
    pageFor: (url) => `${origin}/${DEMO_WARD.slug}${shortLinks.get(url.split('/s/')[1]) ?? '/'}`,
    skipToReminder() {
      const next = nextReminder()
      if (!next) return
      skipped += next.sendAt.getTime() - now().getTime()
      reminded = true
      skips++
      textSoon(ownerId, reminderText(next.appointment.startsAt, details(next.appointment)).body)
      changed()
    },
  }
}
