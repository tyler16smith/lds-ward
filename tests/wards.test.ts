import { createHash } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settled } from '../server/after.ts'
import { db, rowsOf } from '../server/db.ts'
import { addWard, renameWard } from '../server/new-ward.ts'
import { rawRoutes, routes } from '../server/route.ts'
import * as t from '../server/schema.ts'
import { saveUpload } from '../server/uploads.ts'
import type { ApiKey, SessionUser } from '../shared/contract.ts'
import type { SurveyPayload } from '../shared/inputs.ts'
import { addDays, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { FIRST_WARD, isSitePath, isWardSlug, suggestSlug } from '../shared/wards.ts'
import { bird, startBird, textIn } from './bird.ts'
import { addAccount, call, form, json, png, resetDatabase, signIn } from './helpers.ts'

const SECOND_WARD = 'provo-ysa-999'
const DAY = addDays(wardToday(), 7)
const at = (clock: string) => wardInstant(DAY, clock)
const SAM = '+18015550100'
const PICTURE = 'smf_a'
const PHONE = 'a phone session'
const addMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000)
const token = (ward: number) => `${'t'.repeat(15)}${ward}`

/**
 * One row in every ward-owned table, for each of two wards. The first ward's ids are all 1 and the second's
 * are all 2. Everything someone could read says "Ward1" or "Ward2".
 */
async function setUp() {
  const [second] = await db.insert(t.wards).values({ slug: SECOND_WARD }).returning()
  expect(second.id).toBe(2)
  await db.insert(t.settings).values({
    id: 2, wardName: 'Ward2', shortName: 'Ward2', city: 'Ward2', stakeName: 'Ward2', tagline: 'Ward2', sacramentTime: '9:00 AM',
    secondHourTime: '10:00 AM', address: 'Ward2', mapsQuery: 'Ward2', welcomeLetter: 'Ward2',
  })
  // A phone belongs to a person, so it isn't in either ward.
  await db.insert(t.phoneSessions).values({ idHash: createHash('sha256').update(PHONE).digest('base64url'), mobile: SAM, expiresAt: addMinutes(60) })
  const urls: string[] = []
  for (const wardId of [1, 2]) {
    const name = `Ward${wardId}`
    const id = wardId
    await db.insert(t.leaders).values({ wardId, name, calling: 'Bishop', takesAppointments: true, listed: true })
    await db.insert(t.leaderHours).values({ wardId, leaderId: id, weekday: weekday(DAY), starts: '13:00', ends: '18:00' })
    await db.insert(t.leaderDateChanges).values({ wardId, leaderId: id, date: addDays(DAY, 1), kind: 'closed' })
    await db.insert(t.announcements).values({ wardId, body: name })
    await db.insert(t.events).values({ wardId, date: DAY, title: name })
    // The same slug in both, which used to be impossible.
    await db.insert(t.appointmentTypes).values({ wardId, slug: 'bishop', name, minutes: 30 })
    await db.insert(t.appointmentTypeLeaders).values({ wardId, typeId: id, leaderId: id })
    await db.insert(t.appointmentSlots).values({ wardId, typeId: id, leaderName: name, startsAt: at('08:00'), endsAt: at('08:30') })
    // The same person, with the same number, in both.
    const url = await saveUpload(png(name))
    urls.push(url!)
    await db.insert(t.members).values({ wardId, name, phone: '801-555-0100', mobile: SAM, birthday: '2000-01-01', photoUrl: url})
    await db.insert(t.textSignups).values({ wardId, mobile: SAM, agreedAt: new Date() })
    await db.insert(t.textConsents).values({ wardId, mobile: SAM, source: 'texts_page', wording: name, adult: true, choices: { offGroups: [], offCategories: [], moved: false }, at: new Date() })
    await db.insert(t.appointments).values({
      wardId, typeId: id, leaderId: id, leaderName: name, startsAt: at('13:00'), endsAt: at('13:30'), name, phone: '801-555-0100',
      memberId: id, manageToken: token(wardId), notes: name,
    })
    await db.insert(t.sacramentPrograms).values({ wardId, date: DAY, presiding: name, published: true })
    await db.insert(t.surveyQuestions).values({ wardId, label: name, kind: 'short' })
    await db.insert(t.surveyResponses).values({ wardId, payload: { fullName: name } as SurveyPayload })
    await db.insert(t.prayerRequests).values({ wardId, name })
    await db.insert(t.dateNights).values({ wardId, host: name, activity: name, guySpots: 5, girlSpots: 5, meetAt: name, manageToken: token(wardId) })
    await db.insert(t.dateNightSignups).values({ wardId, dateNightId: id, name, gender: 'guy' })
    await db.insert(t.photos).values({ wardId, url: `/api/uploads/${name}.png`, submitter: name, approved: true })
    await db.insert(t.rides).values({ wardId, kind: 'offer', name, destination: name, whenText: name, seats: 5, manageToken: token(wardId) })
    await db.insert(t.rideSignups).values({ wardId, rideId: id, name })
    await db.insert(t.heGroups).values({ wardId, name, semester: 'Winter 2027' })
    await db.insert(t.heGroupMembers).values({ wardId, groupId: id, name, apartment: name })
    await db.insert(t.musicalSignups).values({ wardId, name, piece: name })
    await db.insert(t.rsvpEvents).values({ wardId, title: name })
    await db.insert(t.rsvpResponses).values({ wardId, eventId: id, name, attending: true })
    await addAccount('activities', { wardId, name, email: `target${wardId}@example.com`, mustChangePassword: true })
    await db.insert(t.textThreads).values({ wardId, mobile: SAM, memberId: id })
    await db.insert(t.outreachRepeats).values({
      wardId, body: name, typeId: id, audience: name, rule: { who: 'all', changed: [], notBooked: null, withinDays: 0 }, months: 3, startsOn: DAY, nextOn: DAY,
    })
    await db.insert(t.outreach).values({ wardId, requestKey: name, body: name, typeId: id, audience: name, repeatId: id })
    await db.insert(t.outreachRecipients).values({ wardId, outreachId: id, memberId: id, token: token(wardId), status: 'done' })
    await db.insert(t.textLog).values({ wardId, threadId: id, userName: name, action: 'viewed' })
    await db.insert(t.textMessages).values({ wardId, threadId: id, direction: 'in', body: name, kind: 'person', status: 'received', providerId: `sms_ward${wardId}`, numberGroup: 'ward', pictures: 1, media: [{ id: PICTURE, type: 'image/png' }] })
    await db.insert(t.textReports).values({ wardId, mobile: SAM, messageId: id, reason: 'other', note: name })
  }
  // A member's calling in each ward. These come last, so the ids above stay the same.
  for (const wardId of [1, 2]) await db.insert(t.leaders).values({ wardId, name: `Ward${wardId}`, memberId: wardId, calling: `Ward${wardId} Teacher` })
  await addAccount('bishopric', { wardId: 1, email: 'bishop1@example.com', leaderId: 1 })
  await addAccount('bishopric', { wardId: 2, email: 'bishop2@example.com', leaderId: 2 })
  // Someone who can still manage accounts after the bishop is released.
  for (const wardId of [1, 2]) await addAccount('bishopric', { wardId, email: `counselor${wardId}@example.com` })
  return { cookies: [await signIn('bishop1@example.com'), await signIn('bishop2@example.com')], urls }
}

const ownedTables = async () =>
  rowsOf<{ table_name: string }>(
    await db.execute(sql`SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'ward_id' AND table_name <> 'ward_old_slugs' ORDER BY 1`),
  ).map((row) => row.table_name)

/** Everything one ward owns, to prove nothing in it changed. */
async function everythingIn(ward: number) {
  const all: Record<string, unknown> = {}
  for (const table of await ownedTables()) {
    all[table] = rowsOf(await db.execute(sql.raw(`SELECT * FROM "${table}" WHERE ward_id = ${ward} ORDER BY 1, 2, 3`)))
  }
  all.settings = rowsOf(await db.execute(sql.raw(`SELECT * FROM settings WHERE id = ${ward}`)))
  return JSON.stringify(all)
}

/** Queries on a ward-owned table that don't say which ward, other than the ones listed here with a reason. */
async function forgetful(queries: string[]) {
  const owned = (await ownedTables()).join('|')
  const touches = new RegExp(`(?:from|join|update|into)\\s+"?(${owned})"?\\b`, 'i')
  const allowed = [
    /from "sessions"/, // Who is signed in. The account says the ward.
    /"portal_users"\."email" = /, // Signing in.
    /from "photos" where "photos"\."url" = /, // An upload's address doesn't say the ward, so its row does.
    /FROM members WHERE photo_url/, // The same, for a member's or a survey's photo.
    /where \("?photos"?\."?url"? = |"photo_url" = /, // Whether a photo is still used anywhere before its file goes.
    // An appointment, a text, or a person on a list, found by an id that came from a query that did ask.
    /inner join "wards" on "wards"\."id" = "appointments"\."ward_id".* where "appointments"\."id" = \$1$/,
    /^(select|update) .*"text_messages".* where \(?"text_messages"\."(id|thread_id|appointment_id|recipient_id)"/,
    /^update "outreach_recipients" set .* where "outreach_recipients"\."id" in/,
    /^update "appointments" set "texts_ok"/,
    /^select "id", "leader_id", "starts_at", "ends_at" from "appointments" where \("appointments"\."leader_id" in/, // What goes on leaders' calendars.
    /^select "id", "name", "calling" from "leaders" where "leaders"\."id" = \$1$/, // The leader an account is.
    /^update "google_calendars"/, // Reading when leaders are busy, by the same kind of id.
    /from "google_calendars"/, // One person's own calendar connection, or a leader's by an id already checked.
    // A phone belongs to a person who can be in several wards. These find that person's own wards, to route their text.
    /from "text_signups" inner join "wards" .* where \("text_signups"\."mobile" = /,
    // Moving to a ward leaves the person's others, and STOP covers every ward, because they share the numbers.
    /UPDATE text_signups SET left_at = .* WHERE \$\d+::boolean AND mobile = .* AND ward_id <> /s,
    /^update "text_messages" set "status" = \$1 where \(\("text_messages"\."thread_id" in \(select "id" from "text_threads" where "text_threads"\."mobile" = /,
    /from "calendar_feeds"/, // The same, for their private link.
  ]
  return queries.filter((query) => {
    if (!touches.test(query) || allowed.some((ok) => ok.test(query))) return false
    if (/^\s*insert into/i.test(query)) return !/ward_id/.test(query)
    return !/"?ward_id"? = \(?\$\d/.test(query)
  })
}

beforeEach(async () => {
  await resetDatabase()
  vi.useFakeTimers({ toFake: ['Date'], now: wardInstant(wardToday(), '12:00') })
})
afterEach(async () => {
  await settled()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  globalThis.queryLog = undefined
})

const move = { startsAt: at('15:00').toISOString(), notify: false }
const booking = { name: 'Jo', phone: '801-555-0199', startsAt: at('16:00').toISOString() }
const type = { name: 'New', minutes: 30, listed: true }

/** What to send each route that takes an id, a private token, or both. `id` is the ward's own. */
const withIds: Partial<Record<ApiKey, (id: number) => unknown>> = {
  'GET /api/appointments/manage/:token': () => undefined,
  'PUT /api/appointments/manage/:token': (id) => ({ startsAt: at('15:00').toISOString(), leaderId: id }),
  'DELETE /api/appointments/manage/:token': () => undefined,
  'GET /api/invite/:token': () => undefined,
  'POST /api/invite/:token': (id) => ({ startsAt: at('16:00').toISOString(), leaderId: id }),
  'POST /api/datenight/:id/join': () => ({ name: 'Jo', gender: 'girl' }),
  'DELETE /api/datenight/:id': () => undefined,
  'POST /api/rides/:id/join': () => ({ name: 'Jo' }),
  'DELETE /api/rides/:id': () => undefined,
  'PUT /api/portal/accounts/:id': () => ({ name: 'New' }),
  'DELETE /api/portal/accounts/:id': () => undefined,
  'POST /api/portal/accounts/:id/restore': () => undefined,
  'POST /api/portal/accounts/:id/invite': () => undefined,
  'PUT /api/portal/announcements/:id': () => ({ body: 'New' }),
  'DELETE /api/portal/announcements/:id': () => undefined,
  'PUT /api/portal/appointments/:id': (id) => ({ ...move, leaderId: id }),
  'DELETE /api/portal/appointments/:id': () => undefined,
  'GET /api/portal/messages/:id': () => undefined,
  'POST /api/portal/messages/:id': () => ({ body: 'Hi' }),
  'POST /api/portal/messages/:id/read': () => ({ lastMessageId: 1 }),
  'PUT /api/portal/messages/:id/assign': (id) => ({ userId: id + 2 }),
  'PUT /api/portal/messages/:id/done': () => ({ doneTo: 1 }),
  'PUT /api/portal/messages/:id/member': () => ({ memberId: null }),
  'GET /api/portal/texts/:id/media': () => undefined,
  'GET /api/portal/texts/:id/media/file': () => undefined,
  'GET /api/portal/outreach/:id': () => undefined,
  'POST /api/portal/outreach/:id/continue': () => undefined,
  'POST /api/portal/outreach/:id/stop': () => undefined,
  'DELETE /api/portal/outreach/:id/links': () => undefined,
  'POST /api/portal/outreach/repeats/:id/skip': () => ({ nextOn: DAY }),
  'GET /api/portal/outreach/repeats/:id': () => undefined,
  'PUT /api/portal/outreach/repeats/:id': () => ({ body: 'Hi', audience: 'All', who: 'all', changed: [], notBooked: null, withinDays: 0, months: 1, week: null, nextOn: DAY, was: DAY }),
  'DELETE /api/portal/outreach/repeats/:id': () => undefined,
  'PUT /api/portal/schedules/:id': () => ({ takesAppointments: true, breakMinutes: 5, hours: [{ weekday: 1, starts: '10:00', ends: '11:00' }] }),
  'POST /api/portal/schedules/:id/changes': () => ({ date: DAY, kind: 'closed' }),
  'DELETE /api/portal/schedule-changes/:id': () => undefined,
  'DELETE /api/portal/old-times/:id': () => undefined,
  'PUT /api/portal/appointment-types/:id': (id) => ({ ...type, leaderIds: [id] }),
  'PUT /api/portal/events/:id': () => ({ title: 'New' }),
  'DELETE /api/portal/events/:id': () => undefined,
  'PUT /api/portal/leaders/:id': () => ({ name: 'New' }),
  'DELETE /api/portal/leaders/:id': () => undefined,
  'POST /api/portal/leaders/:id/release': () => undefined,
  'PUT /api/portal/members/:id': () => ({ name: 'New' }),
  'DELETE /api/portal/members/:id': () => undefined,
  'PUT /api/portal/survey/questions/:id': () => ({ label: 'New', kind: 'long' }),
  'DELETE /api/portal/survey/questions/:id': () => undefined,
  'POST /api/portal/surveys/:id/add': () => undefined,
  'DELETE /api/portal/surveys/:id': () => undefined,
  'DELETE /api/portal/hegroups/:id': () => undefined,
  'POST /api/portal/hegroups/:id/members': () => ({ name: 'Jo' }),
  'DELETE /api/portal/hegroup-members/:id': () => undefined,
  'POST /api/portal/photos/:id/approve': () => undefined,
  'DELETE /api/portal/photos/:id': () => undefined,
  'DELETE /api/portal/prayers/:id': () => undefined,
  'PUT /api/portal/sacrament/:id': () => ({ date: DAY, presiding: 'New' }),
  'DELETE /api/portal/sacrament/:id': () => undefined,
  'DELETE /api/portal/musical/:id': () => undefined,
  'PUT /api/portal/rsvp/:id': () => ({ title: 'New' }),
  'DELETE /api/portal/rsvp/:id': () => undefined,
}

/** A code for the phone, for the route that checks one. */
let code: string | null = null

/** What to send each route that has no id in its address but changes something. */
const others: Partial<Record<ApiKey, (id: number) => unknown>> = {
  'POST /api/appointments/book': (id) => ({ ...booking, typeId: id, leaderId: id }),
  'POST /api/survey': () => form({ fullName: 'Jo' }),
  'POST /api/texts/code': () => ({ phone: '801-555-0100' }),
  'POST /api/texts/verify': () => ({ phone: '801-555-0100', code }),
  'POST /api/texts/agree': () => ({ agreed: true, adult: true }),
  'PUT /api/texts': () => ({ offGroups: ['ward'], offCategories: ['direct'] }),
  'POST /api/texts/stop': () => undefined,
  'POST /api/texts/leave': () => undefined,
  'POST /api/texts/report': () => ({ reason: 'other' }),
  'POST /api/texts/signout': () => undefined,
  'POST /api/prayer': () => ({ name: 'Jo' }),
  'POST /api/datenight': () => ({ host: 'Jo', activity: 'Games', guySpots: 1, girlSpots: 1, meetAt: 'Here' }),
  'POST /api/photos': () => form({ photo: png('new') }),
  'POST /api/rides': () => ({ kind: 'offer', name: 'Jo', destination: 'There', whenText: 'Now', seats: 1 }),
  'POST /api/musical': () => ({ name: 'Jo', piece: 'Song' }),
  'POST /api/rsvp': (id) => ({ eventId: id, name: 'Jo', attending: true }),
  'POST /api/portal/texting': () => ({ smsName: 'New' }),
  'POST /api/portal/accounts': (id) => ({ name: 'Jo', email: 'jo@example.com', role: 'clerk', leaderId: id }),
  'POST /api/portal/announcements': () => ({ body: 'Hi' }),
  'POST /api/portal/appointments': (id) => ({ ...booking, typeId: id, leaderId: id }),
  'POST /api/portal/my-calendar/google': () => undefined,
  'DELETE /api/portal/my-calendar/google': () => undefined,
  'POST /api/portal/my-calendar/sync': () => undefined,
  'POST /api/portal/my-calendar/feed': () => undefined,
  'DELETE /api/portal/my-calendar/feed': () => undefined,
  'POST /api/portal/messages/read': () => ({}),
  'PUT /api/portal/my-alerts': () => ({ phone: '801-555-0177', agreed: true, backup: true }),
  'DELETE /api/portal/my-alerts': () => undefined,
  'POST /api/portal/outreach': (id) => ({ requestKey: '7d1c2f0e-3b8a-4c55-9a51-2f4f1f0f7a11', audience: 'All', body: 'Hi', typeId: id, memberIds: [id] }),
  'POST /api/portal/outreach/test': (id) => ({ body: 'Hi', typeId: null, memberId: id }),
  'POST /api/portal/appointment-types': (id) => ({ ...type, leaderIds: [id] }),
  'POST /api/portal/events': () => ({ date: DAY, title: 'New' }),
  'POST /api/portal/leaders': (id) => ({ memberId: id, calling: 'Clerk' }),
  'POST /api/portal/members': () => ({ name: 'New', phone: '801-555-0188' }),
  'POST /api/portal/members/import': () => ({ members: [{ name: 'New', phone: '801-555-0188', calling: 'Clerk' }] }),
  'POST /api/portal/hegroups': () => ({ name: 'New', semester: 'Winter 2027' }),
  'POST /api/portal/sacrament': () => ({ date: DAY }),
  'POST /api/portal/rsvp': () => ({ title: 'New' }),
  'PUT /api/portal/survey': () => ({ question: 'major', on: false }),
  'POST /api/portal/survey/questions': () => ({ label: 'New', kind: 'choice', choices: ['A', 'B'] }),
  'PUT /api/portal/settings': () => ({
    wardName: 'New', shortName: 'New', city: 'New', stakeName: 'New', tagline: 'New', sacramentTime: '1', secondHourTime: '2',
    address: 'New', mapsQuery: 'New', welcomeLetter: 'New', semester: 'New',
  }),
}

/** Texting is on, and Bird has the picture. */
async function withPictures() {
  await startBird()
  bird.files = { [PICTURE]: ['image/png', 'picture'] }
}

// Saying which wards may text is about every ward, and only the site's owner can. tests/texts.test.ts covers it.
const wardRoutes = routes.filter((route) => !isSitePath(route.key.split(' ')[1]) && route.access !== 'text_wards')
/** Calls a route with one ward's id or token, from any ward's address. */
function send(key: ApiKey, id: number, options: { cookie?: string; ward?: string }) {
  const [method, path] = key.split(' ')
  const filled = path.replace(':id', String(id)).replace(':token', token(id))
  const query = /^DELETE \/api\/(datenight|rides)\//.test(key) ? `?token=${token(id)}` : key.includes('slots') ? '?type=bishop' : key.endsWith('/file') ? `?file=${PICTURE}` : ''
  const cookie = path.startsWith('/api/texts') ? `phone_session=${PHONE}` : options.cookie
  return call(method, filled + query, { ...options, cookie, body: (withIds[key] ?? others[key])?.(id) })
}

// Adding a route means adding it to one of the lists above, so nobody forgets the other wards.
it('knows every route', () => {
  const expected = wardRoutes.map((route) => route.key)
  const isRead = (key: string) => key.startsWith('GET') && !key.includes(':')
  expect(expected.filter((key) => !isRead(key) && !(key in withIds) && !(key in others))).toEqual([])
  expect([...Object.keys(withIds), ...Object.keys(others)].filter((key) => !(expected as string[]).includes(key))).toEqual([])
})

describe('a ward', () => {
  it.each(Object.keys(withIds) as ApiKey[])('keeps its rows from the other ward: %s', async (key) => {
    const { cookies } = await setUp()
    if (key.includes('/texts/')) await withPictures()
    const [one, two] = [await everythingIn(1), await everythingIn(2)]
    const cookie = key.includes('/portal/') ? cookies[0] : undefined

    // The other ward's row, asked for in this ward.
    const res = await send(key, 2, { cookie })
    expect(res.status, await res.clone().text()).toBe(404)
    expect(await res.text()).not.toContain('Ward2')
    // And the other way around. The second ward can't text, which it hears first.
    const reverse = await send(key, 1, { cookie: cookie && cookies[1], ward: SECOND_WARD })
    expect(key.includes('/messages/') || key.includes('/outreach/') ? [404, 503] : [404]).toContain(reverse.status)
    expect(await everythingIn(1)).toBe(one)
    expect(await everythingIn(2)).toBe(two)

    // The same call works on its own row, so those refusals weren't for another reason.
    // They already have this appointment, so the link wouldn't book another.
    // And nobody is released while someone is coming to meet them.
    if (key === 'POST /api/invite/:token' || key.endsWith('/release')) await db.delete(t.appointments).where(eq(t.appointments.id, 1))
    globalThis.queryLog = []
    const own = await send(key, 1, { cookie })
    await settled()
    const queries = globalThis.queryLog
    globalThis.queryLog = undefined
    expect(own.status, await own.clone().text()).toBe(200)
    expect(await own.text()).not.toContain('Ward2')
    expect(await everythingIn(2)).toBe(two)
    expect(await forgetful(queries)).toEqual([])
  })

  it.each(Object.keys(others) as ApiKey[])('changes only itself: %s', async (key) => {
    const { cookies } = await setUp()
    if (key === 'POST /api/texts/verify') code = (await json('POST /api/texts/code', { body: { phone: '801-555-0100' } })).code
    const two = await everythingIn(2)
    const cookie = key.includes('/portal/') ? cookies[0] : undefined
    globalThis.queryLog = []
    const res = await send(key, 1, { cookie })
    await settled()
    const queries = globalThis.queryLog
    globalThis.queryLog = undefined
    expect(res.status, await res.clone().text()).toBe(200)
    expect(await everythingIn(2)).toBe(two)
    expect(await forgetful(queries)).toEqual([])
  })

  it('shows nothing from the other one', async () => {
    const { cookies } = await setUp()
    const reads = wardRoutes.filter(({ key }) => key.startsWith('GET') && !key.includes(':'))
    for (const [ward, slug] of [[1, FIRST_WARD], [2, SECOND_WARD]] as const) {
      const seen: string[] = []
      for (const { key } of reads) {
        globalThis.queryLog = []
        const res = await send(key, ward, { cookie: cookies[ward - 1], ward: slug })
        const text = await res.text()
        await settled()
        expect(res.status, `${key}: ${text}`).toBe(200)
        expect(text, key).not.toContain(`Ward${3 - ward}`)
        expect(await forgetful(globalThis.queryLog), key).toEqual([])
        if (text.includes(`Ward${ward}`)) seen.push(key)
      }
      // Most show something of their own, so this isn't passing because they're all empty.
      const quiet = reads.map(({ key }) => key).filter((key) => !seen.includes(key))
      // Someone's alerts are only about themselves.
      const own = ['GET /api/portal/my-alerts', 'GET /api/portal/texting', 'GET /api/texts']
      expect(quiet.sort()).toEqual((ward === 1 ? ['GET /api/site', ...own] : own).sort())
    }
  })

  it('has leaders who are nobody in the other one', async () => {
    const { cookies } = await setUp()
    await addAccount('elders_quorum', { wardId: 1, email: 'eq@example.com' })
    const presidency = await signIn('eq@example.com')
    const two = await everythingIn(2)
    for (const { key, access } of wardRoutes) {
      if (access === 'public') continue
      for (const cookie of [cookies[0], presidency]) {
        const res = await send(key, 2, { cookie, ward: SECOND_WARD })
        expect(res.status, key).toBe(403)
        expect(await res.text(), key).toBe('{"error":"Your account is for a different ward."}')
      }
    }
    expect(await everythingIn(2)).toBe(two)
  })
})

describe('a leader from another ward, on a public page', () => {
  it('can’t remove what people post, or skip the photo review', async () => {
    const { cookies } = await setUp()
    const two = await everythingIn(2)
    for (const path of ['/api/datenight/2', '/api/rides/2']) {
      expect((await call('DELETE', path, { cookie: cookies[0], ward: SECOND_WARD })).status).toBe(403)
    }
    expect(await everythingIn(2)).toBe(two)
    const sent = await call('POST', '/api/photos', { cookie: cookies[0], ward: SECOND_WARD, body: form({ photo: png('new') }) })
    expect(await sent.json()).toEqual({ ok: true, pending: true })
  })

  it('can’t open a member’s photo', async () => {
    const { cookies, urls } = await setUp()
    expect((await call('GET', urls[0], { cookie: cookies[0] })).status).toBe(200)
    expect((await call('GET', urls[1], { cookie: cookies[0] })).status).toBe(404)
    expect((await call('GET', urls[1], { cookie: cookies[1] })).status).toBe(200)
    expect((await call('GET', urls[1])).status).toBe(404)
  })
})

describe('ids sent from the browser', () => {
  it('can’t reach into the other ward', async () => {
    const { cookies: [cookie] } = await setUp()
    const two = await everythingIn(2)
    const tries: [string, string, unknown, number][] = [
      ['POST', '/api/appointments/book', { ...booking, typeId: 2 }, 404],
      ['POST', '/api/rsvp', { eventId: 2, name: 'Jo', attending: true }, 400],
      ['POST', '/api/portal/appointments', { ...booking, typeId: 1, leaderId: 2 }, 404],
      ['POST', '/api/portal/appointments', { ...booking, typeId: 2, leaderId: 1 }, 404],
      ['PUT', '/api/portal/appointments/1', { ...move, leaderId: 2 }, 404],
      ['PUT', '/api/portal/messages/1/member', { memberId: 2 }, 404],
      ['PUT', '/api/portal/messages/1/assign', { userId: 4 }, 404],
      ['POST', '/api/portal/outreach/test', { body: 'Hi', typeId: null, memberId: 2 }, 404],
      ['POST', '/api/portal/outreach', { requestKey: '7d1c2f0e-3b8a-4c55-9a51-2f4f1f0f7a11', audience: 'x', body: 'Hi', typeId: null, memberIds: [2] }, 400],
      ['POST', '/api/portal/outreach', { requestKey: '7d1c2f0e-3b8a-4c55-9a51-2f4f1f0f7a12', audience: 'x', body: '{booking link}', typeId: 2, memberIds: [1] }, 404],
      ['POST', '/api/portal/outreach', { requestKey: '7d1c2f0e-3b8a-4c55-9a51-2f4f1f0f7a13', audience: 'x', body: 'See {link}', eventId: 2, memberIds: [1] }, 404],
      ['POST', '/api/portal/accounts', { name: 'Jo', email: 'jo@example.com', role: 'clerk', leaderId: 2 }, 404],
      ['PUT', '/api/portal/accounts/1', { leaderId: 2 }, 404],
      ['POST', '/api/portal/leaders', { calling: 'Clerk', memberId: 2 }, 404],
      ['PUT', '/api/portal/leaders/1', { memberId: 2 }, 404],
    ]
    for (const [method, path, body, status] of tries) {
      const res = await call(method, path, { cookie, body })
      expect([status, 404], `${method} ${path}: ${await res.text()}`).toContain(res.status)
    }
    // A leader who isn't this ward's is left out.
    await call('POST', '/api/portal/appointment-types', { cookie, body: { ...type, leaderIds: [1, 2] } })
    const { types } = await json('GET /api/portal/appointments', { cookie })
    expect(types.find((row) => row.name === 'New')?.leaderIds).toEqual([1])
    expect(await everythingIn(2)).toBe(two)
  })

  it('are refused by the database too', async () => {
    await setUp()
    const links: Record<string, string> = {
      leader_hours: 'leader_id', leader_date_changes: 'leader_id', appointment_type_leaders: 'leader_id', appointment_slots: 'type_id',
      appointments: 'leader_id', survey_responses: 'member_id', date_night_signups: 'date_night_id', ride_signups: 'ride_id',
      he_group_members: 'group_id', rsvp_responses: 'event_id', portal_users: 'leader_id', text_threads: 'member_id',
      leaders: 'member_id', text_messages: 'thread_id', outreach: 'type_id', outreach_recipients: 'member_id', outreach_repeats: 'type_id',
    }
    for (const [table, column] of Object.entries(links)) {
      await expect(db.execute(sql.raw(`UPDATE ${table} SET ${column} = 2 WHERE ward_id = 1`)), table).rejects.toThrow()
    }
    await expect(db.execute(sql`UPDATE outreach SET repeat_id = 2 WHERE ward_id = 1`)).rejects.toThrow()
  })

  it('leave a row in its ward when what it points to is deleted', async () => {
    await setUp()
    await db.execute(sql`DELETE FROM leaders WHERE id = 1`)
    const rows = await db.execute(sql`SELECT ward_id, leader_id FROM appointments WHERE id = 1`)
    expect(rowsOf(rows)).toEqual([{ ward_id: 1, leader_id: null }])
  })

  // A new column that points at a ward-owned table needs a rule in a migration, which Drizzle can't write.
  it('each have a rule that keeps them in one ward', async () => {
    const owned = await ownedTables()
    const foreignKeys = rowsOf<{ child: string; parent: string; columns: string }>(
      await db.execute(sql`
        SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent,
          (SELECT string_agg(attname, ',' ORDER BY attname) FROM pg_attribute WHERE attrelid = conrelid AND attnum = ANY(conkey)) AS columns
        FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace`),
    )
    const missing = foreignKeys
      .filter((key) => owned.includes(key.child) && owned.includes(key.parent) && !key.columns.includes('ward_id'))
      .filter((key) => !foreignKeys.some((o) => o.child === key.child && o.parent === key.parent && o.columns.split(',').includes('ward_id') && o.columns.split(',').includes(key.columns)))
    expect(missing).toEqual([])
  })
})

describe('the same phone number in two wards', () => {
  it('is a different member and conversation in each, but one STOP, because they share our numbers', async () => {
    const { cookies } = await setUp()
    const book = (ward: string) =>
      call('POST', '/api/appointments/book', { ward, body: { ...booking, phone: '801-555-0100', typeId: ward === FIRST_WARD ? 1 : 2 } })
    expect((await book(FIRST_WARD)).status).toBe(200)
    expect((await book(SECOND_WARD)).status).toBe(200)
    const booked = await db.select().from(t.appointments)
    expect(booked.filter((row) => row.name === 'Jo').map((row) => [row.wardId, row.memberId])).toEqual([[1, 1], [2, 2]])

    await db.insert(t.textStops).values({ group: 'executive_secretary', mobile: SAM, stopped: true, at: new Date() })
    const optedOut = async (ward: string, cookie: string) => (await json('GET /api/portal/members', { ward, cookie }))[0].optedOut
    expect(await optedOut(FIRST_WARD, cookies[0])).toBe(true)
    expect(await optedOut(SECOND_WARD, cookies[1])).toBe(true)
  })
})

describe('importing members', () => {
  it('never says someone is already in another ward, and ties only its own conversations', async () => {
    const { cookies } = await setUp()
    await db.insert(t.members).values({ wardId: 2, name: 'Jo Lee', phone: '801-555-0177', mobile: '+18015550177' })
    await db.insert(t.textThreads).values([1, 2].map((wardId) => ({ wardId, mobile: '+18015550177' })))
    // Another ward's leader with the same name and calling isn't who this is.
    await db.insert(t.leaders).values({ wardId: 2, name: 'Jo Lee', calling: 'Clerk' })
    const body = { members: [{ name: 'Jo Lee', phone: '801-555-0177', calling: 'Clerk' }] }
    expect(await json('POST /api/portal/members/import', { cookie: cookies[0], body })).toEqual({ added: 1, skipped: 0 })
    expect((await db.select().from(t.members).where(eq(t.members.name, 'Jo Lee'))).map((row) => row.wardId).sort()).toEqual([1, 2])
    expect((await db.select().from(t.leaders).where(eq(t.leaders.name, 'Jo Lee'))).map((row) => [row.wardId, row.memberId !== null]).sort()).toEqual([[1, true], [2, false]])
    const threads = await db.select().from(t.textThreads).where(eq(t.textThreads.mobile, '+18015550177'))
    expect(threads.find((row) => row.wardId === 1)?.memberId).toBeTruthy()
    expect(threads.find((row) => row.wardId === 2)?.memberId).toBeNull()
  })
})

describe('texting', () => {
  it('is off for a ward without a number', async () => {
    const { cookies } = await setUp()
    const at2 = { ward: SECOND_WARD, cookie: cookies[1] }
    expect((await json('GET /api/site', { ward: SECOND_WARD })).texting).toBe(false)
    expect((await json('GET /api/portal/messages', at2)).mode).toBe('off')
    expect((await call('POST', '/api/portal/messages/2', { ...at2, body: { body: 'Hi' } })).status).toBe(503)
    const res = await call('POST', '/api/appointments/book', { ward: SECOND_WARD, body: { ...booking, typeId: 2 } })
    expect(await res.json()).toMatchObject({ texted: false })
    expect((await json('GET /api/texts', { ward: SECOND_WARD })).mode).toBe('off')
    expect((await call('POST', '/api/texts/code', { ward: SECOND_WARD, body: { phone: '801-555-0100' } })).status).toBe(503)
  })

  it('puts a reply only in the ward that’s approved', async () => {
    await setUp()
    const two = await everythingIn(2)
    await startBird()
    await textIn(SAM, 'Hello')
    await textIn(SAM, 'STOP')
    await settled()
    const heard = await db.select().from(t.textMessages).where(eq(t.textMessages.body, 'Hello'))
    expect(heard.map((row) => row.wardId)).toEqual([1])
    expect(await db.select().from(t.textStops)).toMatchObject([{ mobile: SAM, stopped: true }])
    expect(await everythingIn(2)).toBe(two)
  })

  it('needs a name for the ward’s texts', async () => {
    await setUp()
    await expect(db.update(t.wards).set({ texting: true })).rejects.toThrow()
    await expect(db.update(t.wards).set({ smsName: 'x'.repeat(21) })).rejects.toThrow()
  })
})

describe('addresses', () => {
  it('say when there’s no such ward', async () => {
    expect((await call('GET', '/api/site', { ward: 'no-such-ward' })).status).toBe(404)
  })

  it('from before there were several wards mean the first one', async () => {
    await setUp()
    const { app } = await import('../server/app.ts')
    const old = await app.request('/api/events')
    expect(await old.json()).toMatchObject([{ title: 'Ward1' }])
    expect((await app.request('/api/portal/members')).status).toBe(401)
    expect(await (await app.request('/api/calendar/ward.ics')).text()).toContain('Ward1')
  })

  it('give each ward its own calendar to follow, and its own app name', async () => {
    await setUp()
    for (const [slug, own, other] of [[FIRST_WARD, 'Ward1', 'Ward2'], [SECOND_WARD, 'Ward2', 'Ward1']]) {
      const file = await (await call('GET', '/api/calendar.ics', { ward: slug })).text()
      expect(file).toContain(own)
      expect(file).not.toContain(other)
      const manifest = await (await call('GET', '/api/manifest.webmanifest', { ward: slug })).json()
      expect(manifest).toMatchObject({ start_url: `/${slug}` })
    }
    // Both are covered here. A new one that's inside a ward needs a check too.
    expect(rawRoutes.map(({ key }) => key).filter((key) => key.includes(':ward'))).toEqual([
      'GET /api/wards/:ward/calendar.ics',
      'GET /api/wards/:ward/manifest.webmanifest',
      // The numbers, which every ward shares, under this ward's name. tests/texts.test.ts checks it.
      'GET /api/wards/:ward/contacts.vcf',
    ])
  })

  it('always have a hyphen, so a ward can’t hide a page', () => {
    expect(['provo-ysa-172', 'a-b'].every(isWardSlug)).toBe(true)
    expect(['portal', 'api', 'Provo-172', 'a--b', '-a', 'a-', '', 'a/b-c'].some(isWardSlug)).toBe(false)
  })
})

describe('adding a ward', () => {
  const ward = {
    slug: 'provo-ysa-180',
    settings: {
      wardName: 'New Ward', shortName: 'New', city: 'Provo, Utah', stakeName: 'Stake', tagline: 'Hi', sacramentTime: '9:00 AM',
      secondHourTime: '10:00 AM', address: 'Here', mapsQuery: 'Here', welcomeLetter: 'Welcome', semester: 'Winter 2027',
    },
    account: { name: 'Bishop New', email: 'New@Example.com', password: 'a long temporary one' },
  }

  it('gives it settings, appointment types and an account that has to choose a password', async () => {
    await addWard({ ...ward, listed: true })
    const home = await json('GET /api/home', { ward: ward.slug })
    expect(home.settings.wardName).toBe('New Ward')
    expect(home.leaders).toEqual([])
    const cookie = await signIn('new@example.com', ward.account.password)
    expect((await json('GET /api/portal/me', { cookie })).user).toMatchObject({ ward: ward.slug, role: 'bishopric', mustChangePassword: true, texting: false })
    expect(await db.select().from(t.appointmentTypes)).toHaveLength(7)
    expect((await json('GET /api/wards')).map((row) => row.slug)).toEqual([ward.slug, FIRST_WARD])
  })

  it('leaves nothing behind when it fails', async () => {
    await addAccount('clerk', { email: 'new@example.com' })
    await expect(addWard(ward)).rejects.toThrow()
    await expect(addWard({ ...ward, slug: 'nohyphen' })).rejects.toThrow('hyphen')
    await expect(addWard({ ...ward, slug: FIRST_WARD })).rejects.toThrow('address')
    expect(await db.select().from(t.wards)).toHaveLength(1)
  })

  it('keeps old addresses working when one changes, and never reuses them', async () => {
    await renameWard(FIRST_WARD, 'provo-ysa-200')
    expect((await json('GET /api/site', { ward: FIRST_WARD })).slug).toBe('provo-ysa-200')
    await expect(addWard({ ...ward, slug: FIRST_WARD })).rejects.toThrow('used to be')
    await expect(renameWard('no-such-ward', 'a-new-one')).rejects.toThrow('No ward')
    await renameWard('provo-ysa-200', FIRST_WARD)
    expect(await db.select({ slug: t.wardOldSlugs.slug }).from(t.wardOldSlugs)).toEqual([{ slug: 'provo-ysa-200' }])
    expect((await json('GET /api/site', { ward: 'provo-ysa-200' })).slug).toBe(FIRST_WARD)
  })
})

describe('a ward signing itself up', () => {
  const signup = {
    slug: 'orchard-7', wardName: 'Orchard 7th Ward', stakeName: 'Orchard Stake', city: 'Orem, Utah', address: 'Orchard Building',
    sacramentTime: '10:30', name: 'Bishop New', email: 'New@Example.com', password: 'a password of their own', approved: true,
  }
  const start = (extra: object = {}) => call('POST', '/api/wards', { body: { ...signup, ...extra } })

  it('gets a working site and is signed in to it', async () => {
    const res = await start()
    expect(res.status, await res.clone().text()).toBe(200)
    const { user } = (await res.json()) as { user: SessionUser }
    expect(user).toMatchObject({ ward: 'orchard-7', role: 'bishopric', mustChangePassword: false, texting: false, email: 'new@example.com' })
    const cookie = res.headers.get('set-cookie')!.split(';')[0]
    expect(await json('GET /api/portal/members', { cookie, ward: 'orchard-7' })).toEqual([])
    expect(await json('GET /api/site', { ward: 'orchard-7' })).toMatchObject({
      shortName: '7th Ward', sacramentTime: '10:30 AM', secondHourTime: '11:30 AM', texting: false,
    })
    // They can sign in again with the password they chose.
    expect(await signIn('new@example.com', signup.password)).toBeTruthy()
  })

  it('is nobody in the other ward, and changes nothing there', async () => {
    const before = await everythingIn(1)
    const res = await start()
    const cookie = res.headers.get('set-cookie')!.split(';')[0]
    for (const { key, access } of wardRoutes) {
      if (access !== 'public') expect((await send(key, 1, { cookie, ward: FIRST_WARD })).status, key).toBe(403)
    }
    expect(await everythingIn(1)).toBe(before)
  })

  // Anyone could make up a ward, so the front page shows only the ones we know.
  it('isn’t on the front page', async () => {
    await start()
    expect((await json('GET /api/wards')).map((row) => row.slug)).toEqual([FIRST_WARD])
  })

  it('can’t take another ward’s address or email, or ask for anything extra', async () => {
    await addAccount('clerk', { email: 'taken@example.com' })
    await renameWard(FIRST_WARD, 'provo-ysa-200')
    expect((await start({ slug: 'provo-ysa-200' })).status).toBe(409)
    expect((await start({ slug: FIRST_WARD })).status).toBe(409)
    const taken = await start({ email: 'TAKEN@example.com' })
    expect([taken.status, await taken.json()]).toEqual([409, { error: 'That email already has an account.' }])
    for (const bad of [{ slug: 'calendar' }, { slug: 'Orchard-7' }, { password: 'short' }, { approved: false }, { sacramentTime: 'noon' }, { wardName: ' ' }]) {
      expect((await start(bad)).status, JSON.stringify(bad)).toBe(400)
    }
    expect(await db.select().from(t.wards)).toHaveLength(1)
    await start({ texting: true, listed: true, wardId: 1, role: 'clerk' })
    expect(await db.select().from(t.wards).where(eq(t.wards.slug, 'orchard-7'))).toMatchObject([{ texting: false, listed: false }])
  })

  it('is stopped after many tries', async () => {
    for (let i = 0; i < 10; i++) await start({ approved: false })
    expect((await start()).status).toBe(429)
  })

  it('is offered an address that fits its name', () => {
    expect(['Orchard 7th Ward', 'Provo YSA 172nd Ward', 'Canyon View Branch', 'Orchard 7', '  Élan!! 2nd ward '].map(suggestSlug)).toEqual([
      'orchard-7', 'provo-ysa-172', 'canyon-view', 'orchard-7', 'lan-2',
    ])
  })
})
