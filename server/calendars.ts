import { createHash } from 'node:crypto'
import { and, eq, getTableColumns, gt, inArray, isNotNull, isNull, lt, or, type SQL } from 'drizzle-orm'
import { CALENDAR_NAME, ON_CALENDAR } from '../shared/calendars.ts'
import { icsCalendar, icsFile, icsStamp, icsText } from '../shared/ics.ts'
import { can, ROLES } from '../shared/permissions.ts'
import { DAYS_AHEAD } from '../shared/schedule.ts'
import { addDays, wardInstant, wardToday } from '../shared/time.ts'
import { ownLeaders, type Presidency } from './presidency.ts'
import { db } from './db.ts'
import {
  createCalendar,
  deleteCalendar,
  deleteEvent,
  finishConsent,
  freshTokens,
  GoogleError,
  googleMode,
  hasCalendar,
  readBusy,
  revoke,
  writeEvent,
  type Tokens,
} from './google.ts'
import { appointments, calendarFeeds, googleCalendars, leaders, portalUsers, wards } from './schema.ts'
import { seal, unseal } from './seal.ts'
import { appUrl } from './twilio.ts'
import { wardUrl, type Ward } from './ward.ts'

/**
 * Leaders' own calendars. The site is always right about appointments, and their calendar is always
 * right about the rest of their life. So changing an appointment in Google does nothing here.
 */

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE
/** How old busy times can be before opening the booking page reads them again. */
const BUSY_FRESH = 5 * MINUTE
/** Members are waiting, so after this we use what we last read. */
const BUSY_WAIT = 3000
/** Appointments stay on a leader's calendar this long after they're over. */
const KEEP_DAYS = 30

type Google = typeof googleCalendars.$inferSelect & { leaderId: number | null; ward: string }

const mayHaveCalendar = ROLES.filter((role) => can(role, 'appointments'))
/** Someone who can still see appointments. Checked every time, so a changed role takes effect at once. */
const allowed = inArray(portalUsers.role, mayHaveCalendar)

const connected = (where?: SQL): Promise<Google[]> =>
  db
    .select({ ...getTableColumns(googleCalendars), leaderId: portalUsers.leaderId, ward: wards.slug })
    .from(googleCalendars)
    .innerJoin(portalUsers, eq(portalUsers.id, googleCalendars.userId))
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(and(allowed, isNull(googleCalendars.revokedAt), where))

// Reading and writing with Google

const sealedFor = (userId: number) => `google-calendar:${userId}`

/** An access token that works now, or null if this isn't a real connection we may use here. */
async function accessTo(google: Pick<Google, 'id' | 'userId' | 'sealedTokens'>, wait?: { signal: AbortSignal }) {
  if (!google.sealedTokens || googleMode() !== 'on') return null
  const tokens = unseal<Tokens>(sealedFor(google.userId), google.sealedTokens)
  if (!tokens) throw new GoogleError('revoked', 0)
  const fresh = await freshTokens(tokens, wait)
  if (fresh !== tokens) {
    await db
      .update(googleCalendars)
      .set({ sealedTokens: seal(sealedFor(google.userId), fresh) })
      // Unless they connected again meanwhile.
      .where(and(eq(googleCalendars.id, google.id), eq(googleCalendars.sealedTokens, google.sealedTokens)))
  }
  return fresh.access
}

async function wentWrong(google: Pick<Google, 'id' | 'sealedTokens'>, what: string, err: unknown) {
  const reason = err instanceof Error ? err.name : 'unknown error'
  console.error(`${what} for calendar ${google.id} failed: ${reason}`)
  if (!(err instanceof GoogleError) || err.reason !== 'revoked') return
  await db
    .update(googleCalendars)
    .set({ revokedAt: new Date() })
    .where(and(eq(googleCalendars.id, google.id), eq(googleCalendars.sealedTokens, google.sealedTokens ?? '')))
}

// Busy times in

/** What the stand-in is busy with: 1:30 to 2:00 PM tomorrow. */
function sampleBusy() {
  const tomorrow = addDays(wardToday(), 1)
  const at = (clock: string) => wardInstant(tomorrow, clock).toISOString()
  return [{ startsAt: at('13:30'), endsAt: at('14:00') }]
}

async function readOne(google: Omit<Google, 'ward'>, waitFor: number) {
  try {
    const now = new Date()
    const wait = { signal: AbortSignal.timeout(waitFor) }
    const token = await accessTo(google, wait)
    // A real connection we may not use here keeps what it has.
    if (!token && google.sealedTokens) return
    const busy = token ? await readBusy(token, now, new Date(now.getTime() + (DAYS_AHEAD + 2) * DAY), wait) : sampleBusy()
    await db
      .update(googleCalendars)
      .set({ busy, busyReadAt: now })
      // A slow answer never replaces a newer one.
      .where(and(eq(googleCalendars.id, google.id), or(isNull(googleCalendars.busyReadAt), lt(googleCalendars.busyReadAt, now))))
  } catch (err) {
    await wentWrong(google, 'Reading busy times', err)
  }
}

/** Reads busy times that are getting old, or all of them if `now` is true. Returns how many it tried. */
async function refreshBusy(leaderIds: number[], { now = false, waitFor = BUSY_WAIT } = {}) {
  if (leaderIds.length === 0) return 0
  // Marked before asking, so many people opening the page at once ask Google once.
  const claimed = await db
    .update(googleCalendars)
    .set({ busyAskedAt: new Date() })
    .from(portalUsers)
    .where(
      and(
        eq(portalUsers.id, googleCalendars.userId),
        allowed,
        inArray(portalUsers.leaderId, leaderIds),
        isNull(googleCalendars.revokedAt),
        now
          ? undefined
          : or(isNull(googleCalendars.busyAskedAt), lt(googleCalendars.busyAskedAt, new Date(Date.now() - BUSY_FRESH))),
      ),
    )
    .returning({ ...getTableColumns(googleCalendars), leaderId: portalUsers.leaderId })
  await Promise.all(claimed.map((google) => readOne(google, waitFor)))
  return claimed.length
}

/** When these leaders were last known to be busy. Includes a disconnected calendar, since old news is better than none. */
export async function knownBusy(leaderIds: number[]) {
  if (leaderIds.length === 0) return []
  const rows = await db
    .select({ leaderId: portalUsers.leaderId, busy: googleCalendars.busy })
    .from(googleCalendars)
    .innerJoin(portalUsers, eq(portalUsers.id, googleCalendars.userId))
    .where(and(allowed, inArray(portalUsers.leaderId, leaderIds)))
  const now = new Date()
  return rows.flatMap(({ leaderId, busy }) =>
    leaderId === null
      ? []
      : busy
          .map((b) => ({ leaderId, startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt) }))
          .filter((b) => b.endsAt > now),
  )
}

/** When these leaders are busy, as of a few minutes ago. With `now`, as of this moment if Google answers in time. */
export async function busyTimes(leaderIds: number[], options?: { now?: boolean }) {
  await refreshBusy(leaderIds, options)
  return knownBusy(leaderIds)
}

// Appointments out

/** Where an event on a leader's calendar sends them. */
const linkFor = (slug: string) => wardUrl({ slug }, ON_CALENDAR.path)

/** Every appointment that belongs on these leaders' calendars, by leader. */
async function appointmentsOf(leaderIds: number[]) {
  const out = new Map<number, Record<string, string>>()
  if (leaderIds.length === 0) return out
  const rows = await db
    .select({
      id: appointments.id,
      leaderId: appointments.leaderId,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
    })
    .from(appointments)
    .where(
      and(
        inArray(appointments.leaderId, leaderIds),
        eq(appointments.status, 'booked'),
        gt(appointments.endsAt, new Date(Date.now() - KEEP_DAYS * DAY)),
      ),
    )
  for (const { id, leaderId, startsAt, endsAt } of rows) {
    if (leaderId === null || !startsAt || !endsAt) continue
    const times = out.get(leaderId) ?? {}
    times[id] = `${startsAt.toISOString()}/${endsAt.toISOString()}`
    out.set(leaderId, times)
  }
  return out
}

/** What has to change for a calendar to hold exactly `wanted`. */
export function planFor(wanted: Record<string, string>, written: Record<string, string>) {
  return {
    write: Object.entries(wanted).filter(([id, times]) => written[id] !== times),
    remove: Object.keys(written).filter((id) => !(id in wanted)),
  }
}

async function planOf(google: Google) {
  const wanted = google.leaderId === null ? {} : ((await appointmentsOf([google.leaderId])).get(google.leaderId) ?? {})
  return planFor(wanted, google.written)
}

const isDone = ({ write, remove }: ReturnType<typeof planFor>) => write.length + remove.length === 0

const load = async (id: number) => (await connected(eq(googleCalendars.id, id))).at(0)

/** Makes one round of changes. Whatever it can't finish is still in the next plan. */
async function write(google: Google, { check }: { check: boolean }) {
  const token = await accessTo(google)
  const save = (values: Partial<typeof googleCalendars.$inferInsert>) =>
    db.update(googleCalendars).set(values).where(eq(googleCalendars.id, google.id))
  if (!token) {
    // The stand-in "has" everything. A real calendar we may not touch here stays as it is.
    if (google.sealedTokens) return
    const { write: changed, remove } = await planOf(google)
    const written = { ...google.written, ...Object.fromEntries(changed) }
    for (const id of remove) delete written[id]
    await save({ written })
    return
  }

  let calendar = google.calendarId
  // They may have deleted our calendar in Google.
  if (calendar && check && !(await hasCalendar(token, calendar))) calendar = null
  if (!calendar) {
    google.written = {}
    calendar = await createCalendar(token)
    await save({ calendarId: calendar, written: {} })
  }

  const plan = await planOf(google)
  const written = { ...google.written }
  // First say we aren't sure about these. If this stops halfway, the next round still knows they may be there.
  for (const [id] of plan.write) written[id] = ''
  await save({ written })
  const stopAt = Date.now() + MINUTE
  try {
    for (const [id, times] of plan.write) {
      if (Date.now() > stopAt) break
      const [startsAt, endsAt] = times.split('/')
      await writeEvent(token, calendar, id, { startsAt, endsAt, link: linkFor(google.ward) })
      written[id] = times
    }
    for (const id of plan.remove) {
      if (Date.now() > stopAt) break
      await deleteEvent(token, calendar, id)
      delete written[id]
    }
    await save({ written })
  } catch (err) {
    const gone = err instanceof GoogleError && err.reason === 'gone'
    // Our calendar was deleted, so the next round makes a new one.
    await save(gone ? { calendarId: null, written: {} } : { written })
    if (!gone) throw err
  }
}

async function pushOne(id: number, check: boolean) {
  for (let round = 0; round < 5; round++) {
    const before = await load(id)
    if (!before || (!check && isDone(await planOf(before)))) return
    const now = new Date()
    const mine = await db
      .update(googleCalendars)
      .set({ writingUntil: new Date(now.getTime() + 2 * MINUTE) })
      .where(and(eq(googleCalendars.id, id), or(isNull(googleCalendars.writingUntil), lt(googleCalendars.writingUntil, now))))
      .returning({ id: googleCalendars.id })
    // Someone else is writing. They look for changes again when they finish, so they'll see this one.
    if (mine.length === 0) return
    try {
      const google = await load(id)
      if (google) await write(google, { check })
    } catch (err) {
      await wentWrong(before, 'Writing appointments', err)
      return
    } finally {
      await db.update(googleCalendars).set({ writingUntil: null }).where(eq(googleCalendars.id, id))
    }
    check = false
  }
}

/**
 * Puts connected calendars in step with the site: one person's, one ward's, or everyone's. It compares, rather than being told what
 * changed, so it also catches up on anything an earlier try missed. With `check`, it makes sure our
 * calendar is still in their account.
 */
export async function pushAppointments({ userId, wardId, check = false }: { userId?: number; wardId?: number; check?: boolean } = {}) {
  const all = await connected(
    and(
      userId === undefined ? undefined : eq(googleCalendars.userId, userId),
      wardId === undefined ? undefined : eq(portalUsers.wardId, wardId),
    ),
  )
  await Promise.all(all.map(({ id }) => pushOne(id, check)))
  return all.length
}

/** Both directions for everyone. The daily job runs it. */
export async function syncCalendars() {
  const ids = await db.select({ id: leaders.id }).from(leaders)
  await refreshBusy(ids.map((l) => l.id), { now: true, waitFor: 10_000 })
  return pushAppointments({ check: true })
}

/** Both directions for one person, while they wait. */
export async function syncMine({ id, leaderId }: { id: number; leaderId: number | null }) {
  await Promise.all([
    leaderId === null ? null : refreshBusy([leaderId], { now: true, waitFor: 10_000 }),
    pushAppointments({ userId: id, check: true }),
  ])
}

// Connecting

const startOver = { revokedAt: null, busyAskedAt: null, busyReadAt: null, writingUntil: null }

export async function connectStandIn(userId: number) {
  const values = { ...startOver, email: null, sealedTokens: null, calendarId: null, written: {}, busy: [] }
  await db
    .insert(googleCalendars)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: googleCalendars.userId, set: values })
}

export async function connectGoogle(userId: number, code: string, verifier: string) {
  const { tokens, email, complete } = await finishConsent(code, verifier)
  if (!complete) return 'permissions' as const
  if (!tokens) return 'failed' as const
  const [old] = await db.select().from(googleCalendars).where(eq(googleCalendars.userId, userId))
  // The same account again keeps the calendar it has, instead of getting a second one.
  const keep = Boolean(email && old?.email === email && old.calendarId && (await hasCalendar(tokens.access, old.calendarId)))
  const values = {
    ...startOver,
    email,
    sealedTokens: seal(sealedFor(userId), tokens),
    ...(keep ? {} : { calendarId: null, written: {}, busy: [] }),
  }
  await db
    .insert(googleCalendars)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: googleCalendars.userId, set: values })
  return 'connected' as const
}

/**
 * Forgets someone's Google account, and takes our calendar out of it. Returns false if we couldn't,
 * so they know to delete it themselves. Null if they had none.
 */
export async function disconnectGoogle(userId: number) {
  // Ours goes first, so nothing writes to theirs while we're taking the calendar down.
  const [google] = await db.delete(googleCalendars).where(eq(googleCalendars.userId, userId)).returning()
  if (!google) return null
  if (!google.sealedTokens) return true
  const tokens = unseal<Tokens>(sealedFor(userId), google.sealedTokens)
  if (!tokens || googleMode() !== 'on') return !google.calendarId
  let removed = !google.calendarId
  try {
    const fresh = await freshTokens(tokens)
    if (google.calendarId) await deleteCalendar(fresh.access, google.calendarId)
    removed = true
  } catch (err) {
    console.error(`Removing calendar ${google.id} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
  }
  await revoke(tokens).catch(() => {})
  return removed
}

// The link other calendar apps subscribe to

export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url')

export async function makeFeed(userId: number, token: string) {
  const values = { tokenHash: hashToken(token), createdAt: new Date(), lastReadAt: null }
  await db
    .insert(calendarFeeds)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: calendarFeeds.userId, set: values })
  return `${appUrl()}/api/calendar/feed/${token}.ics`
}

/** Whose link this is, if they may still see appointments. */
export async function feedFor(token: string) {
  const [feed] = await db
    .select({
      userId: calendarFeeds.userId,
      lastReadAt: calendarFeeds.lastReadAt,
      leaderId: portalUsers.leaderId,
      ward: wards.slug,
    })
    .from(calendarFeeds)
    .innerJoin(portalUsers, eq(portalUsers.id, calendarFeeds.userId))
    .innerJoin(wards, eq(wards.id, portalUsers.wardId))
    .where(and(eq(calendarFeeds.tokenHash, hashToken(token)), allowed, isNotNull(portalUsers.leaderId)))
  return feed ?? null
}

export async function feedFile({ userId, lastReadAt, leaderId, ward }: NonNullable<Awaited<ReturnType<typeof feedFor>>>) {
  const now = new Date()
  // Calendar apps ask all day long. Knowing the hour is enough.
  if (!lastReadAt || now.getTime() - lastReadAt.getTime() > 60 * MINUTE) {
    await db.update(calendarFeeds).set({ lastReadAt: now }).where(eq(calendarFeeds.userId, userId))
  }
  const times = leaderId === null ? {} : ((await appointmentsOf([leaderId])).get(leaderId) ?? {})
  return icsFile(
    Object.entries(times).map(([id, span]) => {
      const [startsAt, endsAt] = span.split('/').map((time) => new Date(time))
      return [
        `UID:appointment-${id}@ysa-172nd-ward`,
        `DTSTAMP:${icsStamp(now)}`,
        `DTSTART:${icsStamp(startsAt)}`,
        `DTEND:${icsStamp(endsAt)}`,
        `SUMMARY:${icsText(ON_CALENDAR.title)}`,
        `DESCRIPTION:${icsText(ON_CALENDAR.details)}`,
        `URL:${linkFor(ward)}`,
      ]
    }),
    icsCalendar(CALENDAR_NAME),
  )
}

// What the portal shows

export async function myCalendar({ id, leaderId }: { id: number; leaderId: number | null }) {
  const [leaderRows, googleRows, feedRows, wanted] = await Promise.all([
    leaderId === null
      ? []
      : db.select({ id: leaders.id, name: leaders.name, calling: leaders.calling }).from(leaders).where(eq(leaders.id, leaderId)),
    db.select().from(googleCalendars).where(eq(googleCalendars.userId, id)),
    db
      .select({ createdAt: calendarFeeds.createdAt, lastReadAt: calendarFeeds.lastReadAt })
      .from(calendarFeeds)
      .where(eq(calendarFeeds.userId, id)),
    appointmentsOf(leaderId === null ? [] : [leaderId]),
  ])
  const google = googleRows.at(0)
  const plan = google && planFor((leaderId === null ? null : wanted.get(leaderId)) ?? {}, google.written)
  return {
    leader: leaderRows.at(0) ?? null,
    mode: googleMode(),
    google:
      google && plan
        ? {
            email: google.email,
            simulated: !google.sealedTokens,
            revoked: google.revokedAt !== null,
            busyReadAt: google.busyReadAt,
            waiting: plan.write.length + plan.remove.length,
          }
        : null,
    feed: feedRows.at(0) ?? null,
  }
}

/** Leaders who have to connect Google again, by name. */
export async function disconnectedLeaders(ward: Pick<Ward, 'id'>, presidency: Presidency) {
  const rows = await db
    .selectDistinct({ name: leaders.name })
    .from(googleCalendars)
    .innerJoin(portalUsers, eq(portalUsers.id, googleCalendars.userId))
    .innerJoin(leaders, eq(leaders.id, portalUsers.leaderId))
    .where(and(allowed, isNotNull(googleCalendars.revokedAt), ownLeaders(ward, presidency)))
  return rows.map((r) => r.name)
}
