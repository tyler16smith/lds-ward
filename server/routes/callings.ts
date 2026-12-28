import { and, asc, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import { isVacant, VACANT } from '../../shared/callings.ts'
import { leaderInput } from '../../shared/inputs.ts'
import { can, type Role } from '../../shared/permissions.ts'
import { ORGANIZATIONS, type Organization } from '../../shared/texting.ts'
import { release } from '../callings.ts'
import { db } from '../db.ts'
import { changes, conflict, forbidden, only } from '../http.ts'
import { leaderRoute } from '../route.ts'
import { appointments, appointmentTypeLeaders, leaders, members, portalUsers } from '../schema.ts'
import { inWard, type Ward } from '../ward.ts'

const ok = { ok: true } as const

/**
 * Putting a leader in a presidency lets its accounts see that leader's appointments. So only someone
 * who gives out accounts may, and not once the leader has appointments that others would then see.
 */
async function mayJoin(ward: Ward, role: Role, organization: Organization | null | undefined, id?: number) {
  if (organization === undefined) return
  const [now] = id === undefined ? [] : await db.select().from(leaders).where(inWard(leaders, ward, eq(leaders.id, id)))
  if (organization === (now?.organization ?? null)) return
  if (!can(role, 'accounts')) throw forbidden('Only the bishopric can choose a leader’s presidency.')
  if (!now) return
  const [used] = await db
    .select({
      appointments: exists(db.select().from(appointments).where(eq(appointments.leaderId, now.id))).mapWith(Boolean),
      types: exists(db.select().from(appointmentTypeLeaders).where(eq(appointmentTypeLeaders.leaderId, now.id))).mapWith(Boolean),
      account: exists(
        db.select().from(portalUsers).where(and(eq(portalUsers.leaderId, now.id), inArray(portalUsers.role, [...ORGANIZATIONS]))),
      ).mapWith(Boolean),
    })
    .from(leaders)
    .where(eq(leaders.id, now.id))
  if (used?.appointments) {
    throw conflict('They already have appointments, and a different presidency would see them. Add them as a new leader instead.')
  }
  if (used?.types) throw conflict('Take them off their appointment types under Schedules first.')
  if (used?.account) throw conflict('Change which leader their portal account belongs to first.')
}

const memberNamed = async (ward: Ward, id: number) =>
  only(
    await db.select({ name: members.name }).from(members).where(inWard(members, ward, eq(members.id, id))),
    'That member is no longer on the list.',
  ).name

/** Nobody holds it, so there's nobody's phone, bio or date to keep. */
const nobody = { name: VACANT, memberId: null, phone: null, email: null, bio: null, contactPublic: false, since: null }

type Holder = { name: string; memberId: number | null }

/**
 * Who a saved calling belongs to, given who holds it now. Only a vacant one can be given to someone. Otherwise the
 * new person would take over the last one's appointments, hours and calendar.
 */
async function holderAfter(ward: Ward, now: Holder, body: { name?: string | null; memberId?: number | null }): Promise<Holder> {
  const typed = body.name && !isVacant({ name: body.name }) ? body.name : null
  const releaseFirst = () => conflict(`Release ${now.name} first, then choose who’s next.`)
  if (isVacant(now)) {
    if (body.memberId) return { name: await memberNamed(ward, body.memberId), memberId: body.memberId }
    return { name: typed ?? VACANT, memberId: null }
  }
  if (now.memberId !== null) {
    if (body.memberId && body.memberId !== now.memberId) throw releaseFirst()
    // Unlinking is for a mistake about who this is, so it keeps the name.
    if (body.memberId === null && body.name !== undefined && typed !== now.name) throw releaseFirst()
    return { name: now.name, memberId: body.memberId === undefined ? now.memberId : body.memberId }
  }
  if (body.memberId) return { name: await memberNamed(ward, body.memberId), memberId: body.memberId }
  if (body.name !== undefined && !typed) throw releaseFirst()
  return { name: typed ?? now.name, memberId: null }
}

/** Before callings could be released, people typed TBD over a name. That row still has the person's appointments. */
async function mustBeClean(ward: Ward, id: number) {
  const [used] = await db
    .select({ id: leaders.id })
    .from(leaders)
    .where(
      inWard(
        leaders,
        ward,
        eq(leaders.id, id),
        or(
          exists(db.select().from(appointments).where(eq(appointments.leaderId, leaders.id))),
          exists(db.select().from(portalUsers).where(eq(portalUsers.leaderId, leaders.id))),
        ),
      ),
    )
  if (used) throw conflict('This still has the last person’s appointments or account. Delete the calling and add it again.')
}

export function registerCallingRoutes(app: Hono) {
  leaderRoute(app, 'GET /api/portal/leaders', 'leaders', {}, ({ ward }) =>
    db.select().from(leaders).where(inWard(leaders, ward)).orderBy(asc(leaders.sortOrder), asc(leaders.calling), asc(leaders.id)),
  )

  leaderRoute(app, 'POST /api/portal/leaders', 'leaders', { input: leaderInput }, async ({ body, user, ward }) => {
    await mayJoin(ward, user.role, body.organization)
    const holder = await holderAfter(ward, nobody, body)
    const [row] = await db
      .insert(leaders)
      .values({
        ...body,
        ...(isVacant(holder) ? nobody : holder),
        // Next to others with the same calling, or last.
        sortOrder:
          body.sortOrder ??
          sql`(SELECT COALESCE(min(sort_order) FILTER (WHERE lower(calling) = lower(${body.calling})), max(sort_order) + 1, 1) FROM leaders WHERE ward_id = ${ward.id})`,
        wardId: ward.id,
      })
      .returning()
    return row
  })

  leaderRoute(app, 'PUT /api/portal/leaders/:id', 'leaders', { input: leaderInput.partial() }, async ({ id, body, user, ward }) => {
    changes(body)
    const now = only(await db.select().from(leaders).where(inWard(leaders, ward, eq(leaders.id, id))))
    await mayJoin(ward, user.role, body.organization, id)
    const holder = await holderAfter(ward, now, body)
    if (isVacant(now) && !isVacant(holder)) await mustBeClean(ward, id)
    const saved = await db
      .update(leaders)
      .set({ ...body, ...(isVacant(holder) ? nobody : holder) })
      .where(
        inWard(
          leaders,
          ward,
          eq(leaders.id, id),
          // Two people could be filling the same calling.
          eq(leaders.name, now.name),
          now.memberId === null ? isNull(leaders.memberId) : eq(leaders.memberId, now.memberId),
        ),
      )
      .returning({ id: leaders.id })
    if (saved.length === 0) throw conflict('Someone else just changed who holds this calling. Load the page again.')
    return ok
  })

  leaderRoute(app, 'POST /api/portal/leaders/:id/release', 'leaders', {}, async ({ id, ward }) => {
    const now = only(await db.select().from(leaders).where(inWard(leaders, ward, eq(leaders.id, id))))
    if (isVacant(now)) throw conflict('This calling is already vacant.')
    await release(ward, [now])
    return ok
  })

  leaderRoute(app, 'DELETE /api/portal/leaders/:id', 'leaders', {}, async ({ id, ward }) => {
    only(await db.delete(leaders).where(inWard(leaders, ward, eq(leaders.id, id))).returning())
    return ok
  })
}
