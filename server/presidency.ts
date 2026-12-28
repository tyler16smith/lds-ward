import { eq, inArray } from 'drizzle-orm'
import type { Organization } from '../shared/texting.ts'
import { db } from './db.ts'
import { appointments, appointmentTypeLeaders, appointmentTypes, leaders } from './schema.ts'
import { inWard, type Ward } from './ward.ts'

/**
 * Keeps a presidency to its own leaders, appointments and texts. Each of these takes the ward, and the
 * presidency from presidencyOf(user.role). The bishopric and secretaries see everything in their ward.
 */
export type Presidency = Organization | null
type InWard = Pick<Ward, 'id'>

export const ownLeaders = (ward: InWard, presidency: Presidency) =>
  inWard(leaders, ward, presidency ? eq(leaders.organization, presidency) : undefined)

/** Appointments with its leaders. */
export const ownAppointments = (ward: InWard, presidency: Presidency) =>
  inWard(
    appointments,
    ward,
    presidency
      ? inArray(appointments.leaderId, db.select({ id: leaders.id }).from(leaders).where(ownLeaders(ward, presidency)))
      : undefined,
  )

/** Appointment types that its leaders hold. */
export const ownTypes = (ward: InWard, presidency: Presidency) =>
  inWard(
    appointmentTypes,
    ward,
    presidency
      ? inArray(
          appointmentTypes.id,
          db
            .select({ id: appointmentTypeLeaders.typeId })
            .from(appointmentTypeLeaders)
            .innerJoin(leaders, eq(leaders.id, appointmentTypeLeaders.leaderId))
            .where(ownLeaders(ward, presidency)),
        )
      : undefined,
  )
