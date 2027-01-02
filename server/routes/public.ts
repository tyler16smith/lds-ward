import { asc, desc, eq, gt, isNotNull, sql } from 'drizzle-orm'
import type { Context, Hono } from 'hono'
import { nanoid } from 'nanoid'
import {
  bookingInput,
  dateNightInput,
  dateNightJoinInput,
  inviteInput,
  manageInput,
  musicalInput,
  photoInput,
  prayerInput,
  rideInput,
  rideJoinInput,
  rsvpInput,
  surveyInput,
} from '../../shared/inputs.ts'
import type { Leader, PublicLeader, WardEvent } from '../../shared/contract.ts'
import { FIRST_WARD_FEED_PATH, wardFeedPath } from '../../shared/calendars.ts'
import { icsCalendar, icsFile, wardEventLines } from '../../shared/ics.ts'
import { firstName } from '../../shared/outreach.ts'
import { can } from '../../shared/permissions.ts'
import { toMobile } from '../../shared/texting.ts'
import { wardToday } from '../../shared/time.ts'
import { currentUser } from '../auth.ts'
import { db, rowsOf } from '../db.ts'
import { badRequest, conflict, forbidden, notFound, only, parse, readForm } from '../http.ts'
import { invited } from '../outreach.ts'
import { phoneOf } from '../phones.ts'
import type { Limit } from '../rate-limit.ts'
import { leaderRoute, publicRoute, rawRoute, siteRoute } from '../route.ts'
import { allAppointmentTypes, isOverlap, leadersFreeAt, openTimesFor } from '../schedule.ts'
import {
  announcements,
  appointments,
  appointmentTypes,
  dateNights,
  dateNightSignups,
  events,
  heGroupMembers,
  heGroups,
  leaders,
  members,
  musicalSignups,
  photos,
  prayerRequests,
  rides,
  rideSignups,
  rsvpEvents,
  rsvpResponses,
  sacramentPrograms,
  settings,
  surveyResponses,
  wards,
} from '../schema.ts'
import { readAnswers, surveyFormOf } from '../survey.ts'
import { linkToken } from '../tokens.ts'
import { appointmentChanged, memberWith } from '../texting.ts'
import { offersTexts } from '../sms.ts'
import { readUpload, saveUpload, wardOfUpload } from '../uploads.ts'
import { inWard, settingsOf, wardAt, type Ward } from '../ward.ts'
import { FIRST_WARD, manifestPath } from '../../shared/wards.ts'

const ok = { ok: true } as const

/** Names each field, so a new column stays private until someone adds it here. */
const publicLeader = ({ id, name, calling, phone, email, bio, sortOrder, featured, contactPublic }: Leader): PublicLeader => ({
  id,
  name,
  calling,
  phone: contactPublic ? phone : null,
  email: contactPublic ? email : null,
  bio,
  sortOrder,
  featured,
  contactPublic,
})

const publicEvent = (event: WardEvent): WardEvent =>
  event.locationPrivate ? { ...event, location: null } : event

const publicLeaders = async (ward: Ward) =>
  (await db.select().from(leaders).where(inWard(leaders, ward, eq(leaders.listed, true))).orderBy(asc(leaders.sortOrder), asc(leaders.id))).map(publicLeader)
const publicEvents = async (ward: Ward) =>
  (await db.select().from(events).where(inWard(events, ward)).orderBy(asc(events.date), asc(events.startTime), asc(events.id))).map(publicEvent)

const TIME_TAKEN = 'Someone just took that time. Choose another.'
const TOO_LATE = 'This appointment has already started or was cancelled.'

/** The appointment a private link is for. */
async function managed(c: Context, ward: Ward) {
  const [row] = await db
    .select({ appointment: appointments, type: appointmentTypes })
    .from(appointments)
    .leftJoin(appointmentTypes, eq(appointmentTypes.id, appointments.typeId))
    .where(inWard(appointments, ward, eq(appointments.manageToken, c.req.param('token') ?? '')))
  if (!row) throw notFound('We couldn’t find that appointment. Check that you have the whole link.')
  return row
}

/** Following a link is one request, so this only slows down someone guessing. */
const INVITE_LIMIT: Limit = { max: 120, minutes: 10 }

async function invitation(c: Context, ward: Ward) {
  const found = await invited(ward, c.req.param('token') ?? '')
  if (!found) throw notFound('This link has stopped working.')
  return found
}

type NewBooking = Pick<typeof appointments.$inferInsert, 'name' | 'phone' | 'email' | 'notes'> & {
  leaderId?: number | null
  startsAt: Date
  memberId: number | null | ReturnType<typeof memberWith>
}

async function book(
  c: Context,
  ward: Ward,
  type: typeof appointmentTypes.$inferSelect,
  { leaderId, startsAt, name, phone, email, notes, memberId }: NewBooking,
  invited = false,
) {
  const manageToken = linkToken()
  // Someone can take the time between checking and saving. The database refuses
  // the second booking, and we try the next free leader.
  for (const leader of await leadersFreeAt(type, startsAt, { leaderId })) {
    const booked = await db
      .insert(appointments)
      .values({
        wardId: ward.id,
        typeId: type.id,
        name,
        phone,
        email,
        notes,
        startsAt,
        endsAt: new Date(startsAt.getTime() + type.minutes * 60 * 1000),
        leaderId: leader.id,
        leaderName: leader.name,
        manageToken,
        textsOk: ward.texting,
        memberId,
      })
      .onConflictDoNothing()
      .returning({ id: appointments.id })
    if (booked.length > 0) {
      const [sent, mine] = await Promise.all([appointmentChanged(booked[0].id, 'booked'), phoneOf(c)])
      // Only someone who showed that this phone is theirs hears whether it got a text. A link we texted shows that too.
      const texted = sent && (invited || (mine !== null && mine === toMobile(phone)))
      return { manageToken, leaderName: leader.name, startsAt, texted }
    }
  }
  throw conflict(TIME_TAKEN)
}

const stillAhead = (ward: Ward, id: number) =>
  inWard(appointments, ward, eq(appointments.id, id), eq(appointments.status, 'booked'), gt(appointments.startsAt, new Date()))

async function canSee(c: Context, ward: Pick<Ward, 'id'>, permission: 'photos' | 'members' | 'signups') {
  const user = await currentUser(c, ward)
  return Boolean(user && user.wardId === ward.id && !user.mustChangePassword && can(user.role, permission))
}

export function registerPublicRoutes(app: Hono) {
  siteRoute(app, 'GET /api/health', {}, () => ok)
  // Only what helps someone pick theirs. A ward that signed itself up isn't here, because nobody has checked it.
  siteRoute(app, 'GET /api/wards', {}, () =>
    db
      .select({ slug: wards.slug, name: settings.wardName, stake: settings.stakeName, city: settings.city })
      .from(wards)
      .innerJoin(settings, eq(settings.id, wards.id))
      .where(eq(wards.listed, true))
      .orderBy(asc(settings.wardName), asc(wards.id)),
  )
  publicRoute(app, 'GET /api/site', {}, async ({ ward }) => ({
    ...(await settingsOf(ward)),
    slug: ward.slug,
    texting: ward.texting,
  }))
  publicRoute(app, 'GET /api/events', {}, ({ ward }) => publicEvents(ward))

  // Calendar apps read this, so it isn't JSON. It must never hold more than GET /api/events does.
  const wardCalendar = async (c: Context, ward: Ward) => {
    const [site, rows] = await Promise.all([settingsOf(ward), publicEvents(ward)])
    const now = new Date()
    // Following the ward calendar shouldn't make anyone look busy.
    const lines = rows.map((event) => [...wardEventLines(event, now), 'TRANSP:TRANSPARENT'])
    return c.body(icsFile(lines, icsCalendar(site.wardName)), 200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="ward-calendar.ics"',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
    })
  }
  const PUBLIC_CALENDAR = 'Nothing. It’s the public calendar'
  rawRoute(app, `GET ${wardFeedPath(':ward')}`, PUBLIC_CALENDAR, () => {}, async (c) =>
    wardCalendar(c, await wardAt(c.req.param('ward') ?? '')),
  )
  // The first ward's, from before there were several. People's calendar apps saved it, so it stays for good.
  rawRoute(app, `GET ${FIRST_WARD_FEED_PATH}`, PUBLIC_CALENDAR, () => {}, async (c) =>
    wardCalendar(c, await wardAt(FIRST_WARD)),
  )

  // Lets someone save the ward to their home screen. The app links to it, since the page itself is the same for every ward.
  rawRoute(app, `GET ${manifestPath(':ward')}`, 'Nothing. It’s the ward’s name', () => {}, async (c) => {
    const ward = await wardAt(c.req.param('ward') ?? '')
    const site = await settingsOf(ward)
    return c.body(
      JSON.stringify({
        name: site.wardName,
        short_name: site.shortName,
        start_url: `/${ward.slug}`,
        scope: `/${ward.slug}`,
        display: 'standalone',
        background_color: '#fbf8f3',
        theme_color: '#1e3348',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
      }),
      200,
      { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300' },
    )
  })

  publicRoute(app, 'GET /api/leaders', {}, ({ ward }) => publicLeaders(ward))

  publicRoute(app, 'GET /api/home', {}, async ({ ward }) => {
    const [site, leaderRows, announcementRows, eventRows, types] = await Promise.all([
      settingsOf(ward),
      publicLeaders(ward),
      db.select().from(announcements).where(inWard(announcements, ward)).orderBy(asc(announcements.sortOrder), desc(announcements.id)),
      publicEvents(ward),
      allAppointmentTypes(ward),
    ])
    return {
      settings: site,
      leaders: leaderRows,
      announcements: announcementRows,
      events: eventRows,
      appointmentTypes: types.filter((t) => t.listed),
    }
  })

  // The next published program, or the latest one if nothing is coming up.
  publicRoute(app, 'GET /api/sacrament', {}, async ({ ward }) => {
    const today = sql`${wardToday()}::date`
    const [program] = await db
      .select()
      .from(sacramentPrograms)
      .where(inWard(sacramentPrograms, ward, eq(sacramentPrograms.published, true)))
      .orderBy(
        sql`${sacramentPrograms.date} >= ${today} DESC`,
        sql`abs(${sacramentPrograms.date} - ${today})`,
        desc(sacramentPrograms.id),
      )
      .limit(1)
    return program ?? null
  })

  publicRoute(app, 'GET /api/appointments/slots', {}, async ({ c, ward }) => {
    const all = await allAppointmentTypes(ward)
    const types = all.filter((t) => t.listed)
    // An unlisted type still opens from its own link.
    const type = all.find((t) => t.slug === c.req.query('type')) ?? types[0] ?? null
    const texts = offersTexts(ward)
    return { types, type, texts, ...(type ? await openTimesFor(type) : { leaders: [], times: [] }) }
  })

  publicRoute(app, 'POST /api/appointments/book', { input: bookingInput }, async ({ c, body, ward }) => {
    const type = only(
      await db.select().from(appointmentTypes).where(inWard(appointmentTypes, ward, eq(appointmentTypes.id, body.typeId))),
      'That appointment type no longer exists.',
    )
    return book(c, ward, type, { ...body, memberId: memberWith(ward, toMobile(body.phone)) })
  })

  // The link in a text to a list. Whoever holds it learns a first name, and nothing else about the member.
  publicRoute(app, 'GET /api/invite/:token', { limit: INVITE_LIMIT }, async ({ c, ward }) => {
    const { member, type, booked } = await invitation(c, ward)
    const { slug, name, description, minutes } = type
    return { firstName: firstName(member.name), type: { slug, name, description, minutes }, booked }
  })
  publicRoute(app, 'POST /api/invite/:token', { input: inviteInput }, async ({ c, body, ward }) => {
    const { member, phone, type, booked } = await invitation(c, ward)
    if (booked) throw conflict('You’ve already booked this.')
    return book(c, ward, type, {
      ...body,
      name: member.name,
      phone,
      email: member.email,
      memberId: member.id,
    }, true)
  })

  // Whoever booked can see, move or cancel it with the private link they were given.
  publicRoute(app, 'GET /api/appointments/manage/:token', {}, async ({ c, ward }) => {
    const { type, appointment } = await managed(c, ward)
    const { leaderName, startsAt, endsAt, status } = appointment
    return { leaderName, startsAt, endsAt, status, typeName: type?.name ?? null, typeSlug: type?.slug ?? null }
  })

  publicRoute(app, 'PUT /api/appointments/manage/:token', { input: manageInput }, async ({ c, body, ward }) => {
    const { type, appointment } = await managed(c, ward)
    if (!type) throw conflict('This appointment can’t be moved here. Contact a ward leader.')
    const endsAt = new Date(body.startsAt.getTime() + type.minutes * 60 * 1000)
    const free = await leadersFreeAt(type, body.startsAt, {
      leaderId: body.leaderId,
      prefer: appointment.leaderId,
      ignore: appointment.id,
    })
    for (const leader of free) {
      try {
        // One update, so the old time isn't lost if the new one is taken.
        const moved = await db
          .update(appointments)
          .set({ leaderId: leader.id, leaderName: leader.name, startsAt: body.startsAt, endsAt })
          .where(stillAhead(ward, appointment.id))
          .returning({ id: appointments.id })
        if (moved.length === 0) throw conflict(TOO_LATE)
        await appointmentChanged(appointment.id, 'moved')
        return ok
      } catch (err) {
        if (!isOverlap(err)) throw err
      }
    }
    throw conflict(TIME_TAKEN)
  })

  // The note goes too, since nobody needs it once the appointment is off.
  publicRoute(app, 'DELETE /api/appointments/manage/:token', {}, async ({ c, ward }) => {
    const { appointment } = await managed(c, ward)
    const cancelled = await db
      .update(appointments)
      .set({ status: 'cancelled', notes: null })
      .where(stillAhead(ward, appointment.id))
      .returning({ id: appointments.id })
    if (cancelled.length === 0) throw conflict(TOO_LATE)
    await appointmentChanged(appointment.id, 'cancelled')
    return ok
  })

  publicRoute(app, 'GET /api/survey', {}, ({ ward }) => surveyFormOf(ward))

  // Anyone can send this, so it waits for a leader to add the person to the directory.
  publicRoute(app, 'POST /api/survey', {}, async ({ c, ward }) => {
    const form = await readForm(c)
    const { off, questions } = await surveyFormOf(ward)
    // A page left open can still show a question the ward has turned off since.
    for (const name of off) form.delete(name)
    const payload = { ...parse(surveyInput, Object.fromEntries(form)), answers: readAnswers(form, questions) }
    const photo = form.get('photo')
    const photoUrl = photo instanceof File && photo.size > 0 ? await saveUpload(photo) : null
    await db.insert(surveyResponses).values({ wardId: ward.id, payload, photoUrl })
    return ok
  })

  publicRoute(app, 'POST /api/prayer', { input: prayerInput }, async ({ body, ward }) => {
    await db.insert(prayerRequests).values({ ...body, wardId: ward.id })
    return ok
  })

  // The public lists show how many people joined, not who.
  publicRoute(app, 'GET /api/datenight', {}, async ({ ward }) => {
    const [nights, signups] = await Promise.all([
      db.select().from(dateNights).where(inWard(dateNights, ward)).orderBy(desc(dateNights.createdAt)),
      db.select().from(dateNightSignups).where(inWard(dateNightSignups, ward)),
    ])
    return nights.map(({ manageToken: _token, ...night }) => {
      const joined = signups.filter((s) => s.dateNightId === night.id)
      return {
        ...night,
        joined: joined.length,
        guysJoined: joined.filter((s) => s.gender === 'guy').length,
        girlsJoined: joined.filter((s) => s.gender === 'girl').length,
      }
    })
  })

  publicRoute(app, 'POST /api/datenight', { input: dateNightInput }, async ({ body, ward }) => {
    const manageToken = nanoid(20)
    const [row] = await db.insert(dateNights).values({ ...body, wardId: ward.id, manageToken }).returning({ id: dateNights.id })
    return { id: row.id, manageToken }
  })

  publicRoute(app, 'POST /api/datenight/:id/join', { input: dateNightJoinInput }, async ({ id, body, ward }) => {
    const night = only(
      await db.select().from(dateNights).where(inWard(dateNights, ward, eq(dateNights.id, id))),
      'That date night is no longer posted.',
    )
    const spots = body.gender === 'guy' ? night.guySpots : night.girlSpots
    const joined = await db.execute(sql`
      INSERT INTO date_night_signups (ward_id, date_night_id, name, gender)
      SELECT ${ward.id}::int, ${id}::int, ${body.name}, ${body.gender}
      WHERE (SELECT count(*) FROM date_night_signups
             WHERE date_night_id = ${id} AND gender = ${body.gender}) < ${spots}::int
      RETURNING id
    `)
    if (rowsOf(joined).length === 0) throw conflict(`There are no ${body.gender} spots left.`)
    return ok
  })

  publicRoute(app, 'DELETE /api/datenight/:id', {}, async ({ c, id, ward }) => {
    const row = only(await db.select().from(dateNights).where(inWard(dateNights, ward, eq(dateNights.id, id))))
    if (row.manageToken !== c.req.query('token') && !(await canSee(c, ward, 'signups'))) {
      throw forbidden('This link can’t remove that post.')
    }
    await db.delete(dateNights).where(inWard(dateNights, ward, eq(dateNights.id, id)))
    return ok
  })

  publicRoute(app, 'GET /api/rides', {}, async ({ ward }) => {
    const [rideRows, signups] = await Promise.all([
      db.select().from(rides).where(inWard(rides, ward)).orderBy(desc(rides.createdAt)),
      db.select().from(rideSignups).where(inWard(rideSignups, ward)),
    ])
    return rideRows.map(({ manageToken: _token, ...ride }) => ({
      ...ride,
      joined: signups.filter((s) => s.rideId === ride.id).length,
    }))
  })

  publicRoute(app, 'POST /api/rides', { input: rideInput }, async ({ body, ward }) => {
    const manageToken = nanoid(20)
    const [row] = await db.insert(rides).values({ ...body, wardId: ward.id, manageToken }).returning({ id: rides.id })
    return { id: row.id, manageToken }
  })

  publicRoute(app, 'POST /api/rides/:id/join', { input: rideJoinInput }, async ({ id, body, ward }) => {
    const ride = only(await db.select().from(rides).where(inWard(rides, ward, eq(rides.id, id))), 'That ride is no longer posted.')
    // Drivers can leave seats blank. Someone who needs a ride has no seats to fill.
    const seats = ride.kind === 'offer' && ride.seats ? ride.seats : null
    const joined = await db.execute(sql`
      INSERT INTO ride_signups (ward_id, ride_id, name)
      SELECT ${ward.id}::int, ${id}::int, ${body.name}
      WHERE ${seats}::int IS NULL
         OR (SELECT count(*) FROM ride_signups WHERE ride_id = ${id}) < ${seats}::int
      RETURNING id
    `)
    if (rowsOf(joined).length === 0) throw conflict('That ride is full.')
    return ok
  })

  publicRoute(app, 'DELETE /api/rides/:id', {}, async ({ c, id, ward }) => {
    const row = only(await db.select().from(rides).where(inWard(rides, ward, eq(rides.id, id))))
    if (row.manageToken !== c.req.query('token') && !(await canSee(c, ward, 'signups'))) {
      throw forbidden('This link can’t remove that post.')
    }
    await db.delete(rides).where(inWard(rides, ward, eq(rides.id, id)))
    return ok
  })

  // Who sent a photo is for the leaders reviewing it.
  publicRoute(app, 'GET /api/photos', {}, async ({ ward }) => {
    const rows = await db.select().from(photos).where(inWard(photos, ward, eq(photos.approved, true))).orderBy(desc(photos.createdAt))
    return rows.map((photo) => ({ ...photo, submitter: null }))
  })

  publicRoute(app, 'POST /api/photos', {}, async ({ c, ward }) => {
    const form = await readForm(c)
    const details = parse(photoInput, Object.fromEntries(form))
    const file = form.get('photo')
    if (!(file instanceof File) || file.size === 0) throw badRequest('Photo required')
    const approved = await canSee(c, ward, 'photos')
    const url = await saveUpload(file)
    await db.insert(photos).values({ url, ...details, wardId: ward.id, approved })
    return { ok: true, pending: !approved }
  })

  // Gallery photos are public once approved. Leaders see waiting gallery photos if
  // they review photos, and member or survey photos if they manage members.
  app.get('/api/uploads/:name', async (c) => {
    const name = c.req.param('name')
    const [photo] = await db.select().from(photos).where(eq(photos.url, `/api/uploads/${name}`)).limit(1)
    if (!photo?.approved) {
      // The address doesn't say whose photo it is, so whatever uses it does.
      const owner = photo ? { id: photo.wardId } : await wardOfUpload(name)
      if (!owner || !(await canSee(c, owner, photo ? 'photos' : 'members'))) throw notFound('Not found')
    }
    const upload = await readUpload(name)
    if (!upload) throw notFound('Not found')
    return c.body(upload.body, 200, {
      'Content-Type': upload.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    })
  })

  // Don't publish where people live.
  publicRoute(app, 'GET /api/hegroups', {}, async ({ ward }) => {
    const [groups, people] = await Promise.all([
      db.select().from(heGroups).where(inWard(heGroups, ward)).orderBy(asc(heGroups.name)),
      db.select().from(heGroupMembers).where(inWard(heGroupMembers, ward)).orderBy(desc(heGroupMembers.isLeader), asc(heGroupMembers.name)),
    ])
    return groups.map((group) => ({
      ...group,
      members: people.filter((p) => p.groupId === group.id).map((p) => ({ ...p, apartment: null })),
    }))
  })

  publicRoute(app, 'POST /api/musical', { input: musicalInput }, async ({ body, ward }) => {
    await db.insert(musicalSignups).values({ ...body, wardId: ward.id })
    return ok
  })

  publicRoute(app, 'GET /api/rsvp', {}, ({ ward }) =>
    db.select().from(rsvpEvents).where(inWard(rsvpEvents, ward, eq(rsvpEvents.open, true))).orderBy(asc(rsvpEvents.id)),
  )

  publicRoute(app, 'POST /api/rsvp', { input: rsvpInput }, async ({ body, ward }) => {
    const [event] = await db.select().from(rsvpEvents).where(inWard(rsvpEvents, ward, eq(rsvpEvents.id, body.eventId))).limit(1)
    if (!event?.open) throw badRequest('That RSVP is closed.')
    await db.insert(rsvpResponses).values({ ...body, wardId: ward.id })
    return ok
  })

  // Pages on the main site that only leaders can fill in.
  leaderRoute(app, 'GET /api/birthdays', 'members', {}, ({ ward }) =>
    db
      .select({ id: members.id, name: members.name, birthday: members.birthday })
      .from(members)
      .where(inWard(members, ward, isNotNull(members.birthday)))
      .orderBy(asc(members.name)),
  )

  leaderRoute(app, 'GET /api/flashcards', 'members', {}, async ({ ward }) => {
    const rows = await db
      .select({ id: members.id, name: members.name, photoUrl: members.photoUrl })
      .from(members)
      .where(inWard(members, ward, isNotNull(members.photoUrl)))
    return rows.flatMap((m) => (m.photoUrl ? [{ ...m, photoUrl: m.photoUrl }] : []))
  })
}
