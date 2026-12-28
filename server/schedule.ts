import { and, asc, count, eq, gt, gte, inArray, lt, ne } from 'drizzle-orm'
import { DAYS_AHEAD, openTimes, type LeaderSchedule } from '../shared/schedule.ts'
import { addDays, wardDate, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { busyTimes } from './calendars.ts'
import { db } from './db.ts'
import {
  appointments,
  appointmentTypeLeaders,
  appointmentTypes,
  leaderDateChanges,
  leaderHours,
  leaders,
} from './schema.ts'
import { inWard, type Ward } from './ward.ts'

type AppointmentType = typeof appointmentTypes.$inferSelect

export const allAppointmentTypes = (ward: Pick<Ward, 'id'>) =>
  db.select().from(appointmentTypes).where(inWard(appointmentTypes, ward)).orderBy(asc(appointmentTypes.id))

/**
 * Who can hold a type of appointment, and when they're free. Pass `ignore` when
 * moving an appointment, so it doesn't block its own new time. With `now`, it asks leaders' own
 * calendars again instead of using what we knew a few minutes ago.
 */
export async function openTimesFor(
  type: AppointmentType,
  {
    from = wardToday(),
    to = addDays(wardToday(), DAYS_AHEAD),
    ignore,
    now,
  }: { from?: string; to?: string; ignore?: number; now?: boolean } = {},
) {
  const ward = { id: type.wardId }
  const who = await db
    .select({ id: leaders.id, name: leaders.name, calling: leaders.calling, breakMinutes: leaders.breakMinutes })
    .from(appointmentTypeLeaders)
    .innerJoin(leaders, eq(leaders.id, appointmentTypeLeaders.leaderId))
    .where(inWard(appointmentTypeLeaders, ward, eq(appointmentTypeLeaders.typeId, type.id), eq(leaders.takesAppointments, true)))
    .orderBy(asc(leaders.sortOrder), asc(leaders.id))
  if (who.length === 0) return { leaders: [], times: [] }

  const ids = who.map((l) => l.id)
  const [hours, changes, booked, away] = await Promise.all([
    db.select().from(leaderHours).where(inWard(leaderHours, ward, inArray(leaderHours.leaderId, ids))),
    db
      .select()
      .from(leaderDateChanges)
      .where(inWard(leaderDateChanges, ward, inArray(leaderDateChanges.leaderId, ids), gte(leaderDateChanges.date, from))),
    db
      .select({ leaderId: appointments.leaderId, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
      .from(appointments)
      .where(
        inWard(
          appointments,
          ward,
          inArray(appointments.leaderId, ids),
          eq(appointments.status, 'booked'),
          // A day either side, so an appointment close to midnight still counts.
          gt(appointments.endsAt, wardInstant(addDays(from, -1), '00:00')),
          lt(appointments.startsAt, wardInstant(addDays(to, 2), '00:00')),
          ignore === undefined ? undefined : ne(appointments.id, ignore),
        ),
      ),
    busyTimes(ids, { now }),
  ])
  const schedules = who.map(
    ({ id, breakMinutes }): LeaderSchedule => ({
      id,
      breakMinutes,
      hours: hours.filter((h) => h.leaderId === id),
      changes: changes.filter((c) => c.leaderId === id),
      busy: booked.flatMap((b) =>
        b.leaderId === id && b.startsAt && b.endsAt ? [{ startsAt: b.startsAt, endsAt: b.endsAt }] : [],
      ),
      away: away.filter((b) => b.leaderId === id),
    }),
  )
  return {
    leaders: who.map(({ id, name, calling }) => ({ id, name, calling })),
    times: openTimes({ length: type.minutes, leaders: schedules, from, to }),
  }
}

/**
 * The leaders who could take this exact time, best first. With no `leaderId` ("First available"),
 * that's `prefer` if they're free, then whoever has the fewest bookings that week.
 */
export async function leadersFreeAt(
  type: AppointmentType,
  startsAt: Date,
  { leaderId, prefer, ignore }: { leaderId?: number | null; prefer?: number | null; ignore?: number } = {},
) {
  const date = wardDate(startsAt)
  const open = await openTimesFor(type, { from: date, to: date, ignore, now: true })
  const free = open.leaders.filter(
    (leader) =>
      (!leaderId || leader.id === leaderId) &&
      open.times.some((t) => t.leaderId === leader.id && t.startsAt.getTime() === startsAt.getTime()),
  )
  if (free.length < 2) return free

  const sunday = addDays(date, -weekday(date))
  const totals = await db
    .select({ leaderId: appointments.leaderId, total: count() })
    .from(appointments)
    .where(
      and(
        eq(appointments.wardId, type.wardId),
        eq(appointments.status, 'booked'),
        gte(appointments.startsAt, wardInstant(sunday, '00:00')),
        lt(appointments.startsAt, wardInstant(addDays(sunday, 7), '00:00')),
      ),
    )
    .groupBy(appointments.leaderId)
  const load = (id: number) => (id === prefer ? -1 : (totals.find((t) => t.leaderId === id)?.total ?? 0))
  return free.sort((a, b) => load(a.id) - load(b.id))
}

/** Whether a write failed because the leader already has an appointment then. */
export function isOverlap(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return (err as { code?: string }).code === '23P01' || isOverlap(err.cause)
}
