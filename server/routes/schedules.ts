import { and, asc, eq, gt, gte, inArray, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import { isWardLeader } from '../../shared/callings.ts'
import { nanoid } from 'nanoid'
import {
  appointmentTypeInput,
  dateChangeInput,
  leaderHoursInput,
  portalBookingInput,
  portalMoveInput,
} from '../../shared/inputs.ts'
import { can, presidencyOf } from '../../shared/permissions.ts'
import { isTurnedOff, numberFor, toMobile, type Organization } from '../../shared/texting.ts'
import { wardToday } from '../../shared/time.ts'
import { after } from '../after.ts'
import { busyTimes, disconnectedLeaders, knownBusy } from '../calendars.ts'
import { db, rowsOf } from '../db.ts'
import { badRequest, conflict, only } from '../http.ts'
import { ownAppointments, ownLeaders, ownTypes, type Presidency } from '../presidency.ts'
import { leaderRoute } from '../route.ts'
import { isOverlap } from '../schedule.ts'
import {
  appointments,
  appointmentSlots,
  appointmentTypeLeaders,
  appointmentTypes,
  leaderDateChanges,
  leaderHours,
  leaders,
} from '../schema.ts'
import { signupsIn } from '../signups.ts'
import { appointmentChanged, memberWith, stoppedNumbers } from '../texting.ts'
import { linkToken } from '../tokens.ts'
import { textingMode, whyNotInTest } from '../sms.ts'
import { inWard, type Ward } from '../ward.ts'

const ok = { ok: true } as const
const MINUTE = 60 * 1000
const TAKEN = 'That leader already has an appointment then. Choose another time.'

const typesWithLeaders = async (ward: Ward, presidency: Presidency) => {
  const [types, holders] = await Promise.all([
    db.select().from(appointmentTypes).where(ownTypes(ward, presidency)).orderBy(asc(appointmentTypes.id)),
    db.select().from(appointmentTypeLeaders).where(inWard(appointmentTypeLeaders, ward)),
  ])
  return types.map((type) => ({
    ...type,
    leaderIds: holders.filter((h) => h.typeId === type.id).map((h) => h.leaderId),
  }))
}

const leaderSummary = { id: leaders.id, name: leaders.name, calling: leaders.calling }

const leaderTaking = async (ward: Ward, id: number, presidency: Presidency) =>
  only(
    await db
      .select(leaderSummary)
      .from(leaders)
      .where(and(eq(leaders.id, id), eq(leaders.takesAppointments, true), ownLeaders(ward, presidency))),
    'That leader doesn’t take appointments.',
  )

/** Refuses a leader whose schedule this account can't change. */
const mustBeOwn = async (ward: Ward, id: number, presidency: Presidency) =>
  only(await db.select({ id: leaders.id }).from(leaders).where(and(eq(leaders.id, id), ownLeaders(ward, presidency))))

/** "First available" could be any of a type's leaders, so they all have to come from the same presidency, or from none. */
async function mustMatch(ward: Ward, leaderIds: number[]) {
  const groups = await db
    .selectDistinct({ organization: leaders.organization })
    .from(leaders)
    .where(inWard(leaders, ward, inArray(leaders.id, leaderIds)))
  if (groups.length > 1) {
    throw badRequest('One type can’t mix a presidency with other leaders. Add a separate type for each.')
  }
}

// Sent as text, because each database driver treats a JSON value differently.
const asJson = (value: unknown) => sql`${JSON.stringify(value)}::text::jsonb`

const slugFor = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

export function registerScheduleRoutes(app: Hono) {
  // Appointments
  leaderRoute(app, 'GET /api/portal/appointments', 'appointments', {}, async ({ user, ward }) => {
    const presidency = presidencyOf(user.role)
    const [rows, types, leaderRows, stopped, signups, disconnected] = await Promise.all([
      db
        .select({
          id: appointments.id,
          leaderId: appointments.leaderId,
          leaderName: appointments.leaderName,
          organization: sql<Organization | null>`(SELECT l.organization FROM leaders l WHERE l.id = ${appointments.leaderId})`,
          typeName: appointmentTypes.name,
          startsAt: appointments.startsAt,
          endsAt: appointments.endsAt,
          status: appointments.status,
          name: appointments.name,
          phone: appointments.phone,
          email: appointments.email,
          notes: appointments.notes,
          textsOk: appointments.textsOk,
        })
        .from(appointments)
        .leftJoin(appointmentTypes, eq(appointmentTypes.id, appointments.typeId))
        .where(ownAppointments(ward, presidency))
        .orderBy(asc(appointments.startsAt), asc(appointments.id)),
      typesWithLeaders(ward, presidency),
      db
        .select(leaderSummary)
        .from(leaders)
        .where(and(eq(leaders.takesAppointments, true), ownLeaders(ward, presidency)))
        .orderBy(asc(leaders.sortOrder), asc(leaders.id)),
      stoppedNumbers(ward),
      signupsIn(ward),
      disconnectedLeaders(ward, presidency),
    ])
    const leaderIds = leaderRows.map((l) => l.id)
    const away = await knownBusy(leaderIds)
    // For the next look, so this page never waits on Google.
    after('Reading busy times', () => busyTimes(leaderIds))
    const getsTexts = (phone: string, organization: Organization | null) => {
      const signup = signups.get(toMobile(phone) ?? '')
      return signup !== undefined && !isTurnedOff(signup, numberFor(organization), 'appointments')
    }
    const mayRead = can(user.role, 'appointment_notes')
    return {
      // Secretaries learn that a note exists, never what it says.
      bookings: rows.map(({ organization, ...row }) => ({
        ...row,
        notes: mayRead ? row.notes : null,
        hasNotes: Boolean(row.notes),
        // Whether they'd get texts about it now.
        textsOk: row.textsOk && getsTexts(row.phone, organization) && !stopped.has(`${numberFor(organization)} ${toMobile(row.phone)}`) && !whyNotInTest(ward, toMobile(row.phone)),
      })),
      texts: textingMode(ward) !== 'off',
      types,
      leaders: leaderRows,
      away,
      disconnected,
    }
  })

  // For someone who calls or stops by. It can be outside the leader's hours, but never on top of another appointment.
  leaderRoute(app, 'POST /api/portal/appointments', 'appointments', { input: portalBookingInput }, async ({ body, user, ward }) => {
    const presidency = presidencyOf(user.role)
    if (body.startsAt < new Date()) throw badRequest('Choose a time that hasn’t passed.')
    const [leader, types] = await Promise.all([
      leaderTaking(ward, body.leaderId, presidency),
      db.select().from(appointmentTypes).where(and(eq(appointmentTypes.id, body.typeId), ownTypes(ward, presidency))),
    ])
    const type = only(types, 'That appointment type no longer exists.')
    const booked = await db
      .insert(appointments)
      .values({
        ...body,
        wardId: ward.id,
        leaderName: leader.name,
        endsAt: new Date(body.startsAt.getTime() + type.minutes * MINUTE),
        manageToken: linkToken(),
        textsOk: ward.texting,
        memberId: memberWith(ward, toMobile(body.phone)),
      })
      .onConflictDoNothing()
      .returning({ id: appointments.id })
    if (booked.length === 0) throw conflict(TAKEN)
    await appointmentChanged(booked[0].id, 'booked', { byLeader: true })
    return ok
  })

  leaderRoute(app, 'PUT /api/portal/appointments/:id', 'appointments', { input: portalMoveInput }, async ({ id, body, user, ward }) => {
    const presidency = presidencyOf(user.role)
    const stillBooked = and(eq(appointments.id, id), eq(appointments.status, 'booked'), ownAppointments(ward, presidency))
    if (body.startsAt < new Date()) throw badRequest('Choose a time that hasn’t passed.')
    const [leader, found] = await Promise.all([
      leaderTaking(ward, body.leaderId, presidency),
      db
        .select({ startsAt: appointments.startsAt, endsAt: appointments.endsAt, minutes: appointmentTypes.minutes })
        .from(appointments)
        .leftJoin(appointmentTypes, eq(appointmentTypes.id, appointments.typeId))
        .where(stillBooked),
    ])
    const old = only(found, 'That appointment was cancelled.')
    // Keep its length. Some old bookings have no usable time, so those take the type's.
    const kept = old.startsAt && old.endsAt ? old.endsAt.getTime() - old.startsAt.getTime() : 0
    const length = kept > 0 ? kept : (old.minutes ?? 30) * MINUTE
    try {
      only(
        await db
          .update(appointments)
          .set({
            leaderId: leader.id,
            leaderName: leader.name,
            startsAt: body.startsAt,
            endsAt: new Date(body.startsAt.getTime() + length),
          })
          .where(stillBooked)
          .returning({ id: appointments.id }),
        'That appointment was cancelled.',
      )
    } catch (err) {
      if (isOverlap(err)) throw conflict(TAKEN)
      throw err
    }
    await appointmentChanged(id, 'moved', { notify: body.notify, byLeader: true })
    return ok
  })

  // The note goes too, since nobody needs it once the appointment is off.
  leaderRoute(app, 'DELETE /api/portal/appointments/:id', 'appointments', {}, async ({ c, id, user, ward }) => {
    only(
      await db
        .update(appointments)
        .set({ status: 'cancelled', notes: null })
        .where(and(eq(appointments.id, id), eq(appointments.status, 'booked'), ownAppointments(ward, presidencyOf(user.role))))
        .returning({ id: appointments.id }),
      'That appointment was already cancelled.',
    )
    await appointmentChanged(id, 'cancelled', { notify: c.req.query('notify') !== 'no', byLeader: true })
    return ok
  })

  // Leaders' hours
  leaderRoute(app, 'GET /api/portal/schedules', 'schedules', {}, async ({ user, ward }) => {
    const presidency = presidencyOf(user.role)
    const [leaderRows, hours, changes, types, oldTimes] = await Promise.all([
      db
        .select({
          ...leaderSummary,
          takesAppointments: leaders.takesAppointments,
          breakMinutes: leaders.breakMinutes,
          listed: leaders.listed,
          organization: leaders.organization,
        })
        .from(leaders)
        .where(ownLeaders(ward, presidency))
        .orderBy(asc(leaders.sortOrder), asc(leaders.id)),
      db.select().from(leaderHours).where(inWard(leaderHours, ward)).orderBy(asc(leaderHours.weekday), asc(leaderHours.starts)),
      db
        .select()
        .from(leaderDateChanges)
        .where(inWard(leaderDateChanges, ward, gte(leaderDateChanges.date, wardToday())))
        .orderBy(asc(leaderDateChanges.date), asc(leaderDateChanges.starts)),
      typesWithLeaders(ward, presidency),
      db
        .select()
        .from(appointmentSlots)
        .where(
          inWard(
            appointmentSlots,
            ward,
            eq(appointmentSlots.booked, false),
            eq(appointmentSlots.moved, false),
            gt(appointmentSlots.startsAt, new Date()),
          ),
        )
        .orderBy(asc(appointmentSlots.startsAt)),
    ])
    return {
      leaders: leaderRows
        .filter(isWardLeader)
        .map(({ listed: _listed, organization: _organization, ...leader }) => ({
          ...leader,
          hours: hours.filter((h) => h.leaderId === leader.id),
          changes: changes.filter((c) => c.leaderId === leader.id),
        })),
      types,
      // Nobody knows whose these were, so they aren't a presidency's to sort out.
      oldTimes: presidency ? [] : oldTimes,
    }
  })

  // One statement, so a failure can't leave a leader with no hours.
  leaderRoute(app, 'PUT /api/portal/schedules/:id', 'schedules', { input: leaderHoursInput }, async ({ id, body, user, ward }) => {
    await mustBeOwn(ward, id, presidencyOf(user.role))
    const result = await db.execute(sql`
      WITH leader AS (
        UPDATE leaders SET takes_appointments = ${body.takesAppointments}, break_minutes = ${body.breakMinutes}
        WHERE id = ${id} AND ward_id = ${ward.id} RETURNING id, ward_id
      ), removed AS (
        DELETE FROM leader_hours WHERE leader_id IN (SELECT id FROM leader)
      ), added AS (
        INSERT INTO leader_hours (ward_id, leader_id, weekday, starts, ends)
        SELECT leader.ward_id, leader.id, h.weekday, h.starts, h.ends
        FROM leader, jsonb_to_recordset(${asJson(body.hours)}) AS h(weekday int, starts time, ends time)
      )
      SELECT id FROM leader
    `)
    only(rowsOf(result))
    return ok
  })

  leaderRoute(
    app,
    'POST /api/portal/schedules/:id/changes',
    'schedules',
    { input: dateChangeInput },
    async ({ id, body, user, ward }) => {
      await mustBeOwn(ward, id, presidencyOf(user.role))
      await db.insert(leaderDateChanges).values({ ...body, wardId: ward.id, leaderId: id })
      return ok
    },
  )
  leaderRoute(app, 'DELETE /api/portal/schedule-changes/:id', 'schedules', {}, async ({ id, user, ward }) => {
    const [change] = await db.select().from(leaderDateChanges).where(inWard(leaderDateChanges, ward, eq(leaderDateChanges.id, id)))
    if (change) await mustBeOwn(ward, change.leaderId, presidencyOf(user.role))
    only(await db.delete(leaderDateChanges).where(inWard(leaderDateChanges, ward, eq(leaderDateChanges.id, id))).returning({ id: leaderDateChanges.id }))
    return ok
  })
  // Open times from before leaders had hours, that the migration couldn't match to a leader.
  leaderRoute(app, 'DELETE /api/portal/old-times/:id', 'appointment_types', {}, async ({ id, ward }) => {
    only(
      await db
        .update(appointmentSlots)
        .set({ moved: true })
        .where(inWard(appointmentSlots, ward, eq(appointmentSlots.id, id)))
        .returning({ id: appointmentSlots.id }),
    )
    return ok
  })

  // Appointment types
  leaderRoute(app, 'POST /api/portal/appointment-types', 'appointment_types', { input: appointmentTypeInput }, async ({ body, ward }) => {
    await mustMatch(ward, body.leaderIds)
    const add = (slug: string) =>
      db.execute(sql`
        WITH type AS (
          INSERT INTO appointment_types (ward_id, slug, name, description, minutes, listed)
          VALUES (${ward.id}, ${slug}, ${body.name}, ${body.description ?? null}, ${body.minutes}, ${body.listed})
          ON CONFLICT (ward_id, slug) DO NOTHING RETURNING id, ward_id
        ), held AS (
          INSERT INTO appointment_type_leaders (ward_id, type_id, leader_id)
          SELECT type.ward_id, type.id, leaders.id FROM type, leaders
          WHERE leaders.ward_id = ${ward.id} AND leaders.id IN (SELECT value::int FROM jsonb_array_elements_text(${asJson(body.leaderIds)}))
        )
        SELECT id FROM type
      `)
    const slug = slugFor(body.name) || 'type'
    if (rowsOf(await add(slug)).length === 0) await add(`${slug}_${nanoid(6)}`)
    return ok
  })
  leaderRoute(
    app,
    'PUT /api/portal/appointment-types/:id',
    'appointment_types',
    { input: appointmentTypeInput },
    async ({ id, body, ward }) => {
      await mustMatch(ward, body.leaderIds)
      const result = await db.execute(sql`
        WITH type AS (
          UPDATE appointment_types SET name = ${body.name}, description = ${body.description ?? null},
            minutes = ${body.minutes}, listed = ${body.listed}
          WHERE id = ${id} AND ward_id = ${ward.id} RETURNING id, ward_id
        ), chosen AS (
          SELECT leaders.id FROM leaders
          WHERE leaders.ward_id = ${ward.id} AND leaders.id IN (SELECT value::int FROM jsonb_array_elements_text(${asJson(body.leaderIds)}))
        ), removed AS (
          DELETE FROM appointment_type_leaders
          WHERE type_id IN (SELECT id FROM type) AND leader_id NOT IN (SELECT id FROM chosen)
        ), held AS (
          INSERT INTO appointment_type_leaders (ward_id, type_id, leader_id)
          SELECT type.ward_id, type.id, chosen.id FROM type, chosen ON CONFLICT DO NOTHING
        )
        SELECT id FROM type
      `)
      only(rowsOf(result))
      return ok
    },
  )
}
