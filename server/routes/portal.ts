import { asc, desc, eq, getTableColumns, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import {
  announcementInput,
  eventInput,
  heGroupInput,
  heGroupMemberInput,
  memberImportInput,
  memberInput,
  rsvpEventInput,
  sacramentInput,
  settingsInput,
  surveyBuiltInInput,
  surveyQuestionInput,
} from '../../shared/inputs.ts'
import { can } from '../../shared/permissions.ts'
import { MAX_QUESTIONS } from '../../shared/survey.ts'
import { organizationFor, toMobile } from '../../shared/texting.ts'
import { matchMembers } from '../../shared/memberImport.ts'
import { addWithCallings, callingsByMember, release } from '../callings.ts'
import { db, rowsOf } from '../db.ts'
import { badRequest, changes, conflict, only } from '../http.ts'
import { leaderRoute } from '../route.ts'
import {
  announcements,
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
  surveyQuestions,
  surveyResponses,
} from '../schema.ts'
import { isSignedUp } from '../signups.ts'
import { linkThreads, stoppedAll, stopTextsFor } from '../texting.ts'
import { removeUnusedUpload } from '../uploads.ts'
import { inWard } from '../ward.ts'

const ok = { ok: true } as const

export function registerPortalRoutes(app: Hono) {
  // Site settings
  leaderRoute(app, 'PUT /api/portal/settings', 'settings', { input: settingsInput.partial() }, async ({ body, ward }) => {
    only(await db.update(settings).set(changes(body)).where(eq(settings.id, ward.id)).returning({ id: settings.id }))
    return ok
  })

  // What the ward survey asks. GET /api/survey reads it.
  leaderRoute(app, 'PUT /api/portal/survey', 'settings', { input: surveyBuiltInInput }, async ({ body: { question, on }, ward }) => {
    // Changes only this question, so two leaders at once don't undo each other.
    const others = sql`${settings.surveyOff} - ${question}::text`
    const surveyOff = on ? others : sql`(${others}) || to_jsonb(${question}::text)`
    only(await db.update(settings).set({ surveyOff }).where(eq(settings.id, ward.id)).returning({ id: settings.id }))
    return ok
  })
  leaderRoute(app, 'POST /api/portal/survey/questions', 'settings', { input: surveyQuestionInput }, async ({ body, ward }) => {
    if ((await db.$count(surveyQuestions, inWard(surveyQuestions, ward))) >= MAX_QUESTIONS) {
      throw conflict(`A survey can have up to ${MAX_QUESTIONS} questions of your own. Delete one first.`)
    }
    await db.insert(surveyQuestions).values({ ...body, wardId: ward.id })
    return ok
  })
  leaderRoute(app, 'PUT /api/portal/survey/questions/:id', 'settings', { input: surveyQuestionInput }, async ({ id, body, ward }) => {
    only(await db.update(surveyQuestions).set(body).where(inWard(surveyQuestions, ward, eq(surveyQuestions.id, id))).returning({ id: surveyQuestions.id }))
    return ok
  })
  leaderRoute(app, 'DELETE /api/portal/survey/questions/:id', 'settings', {}, async ({ id, ward }) => {
    only(await db.delete(surveyQuestions).where(inWard(surveyQuestions, ward, eq(surveyQuestions.id, id))).returning({ id: surveyQuestions.id }))
    return ok
  })

  // Announcements
  leaderRoute(app, 'GET /api/portal/announcements', 'announcements', {}, ({ ward }) =>
    db.select().from(announcements).where(inWard(announcements, ward)).orderBy(asc(announcements.sortOrder), desc(announcements.id)),
  )
  leaderRoute(app, 'POST /api/portal/announcements', 'announcements', { input: announcementInput }, async ({ body, ward }) => {
    const [row] = await db.insert(announcements).values({ ...body, wardId: ward.id }).returning()
    return row
  })
  leaderRoute(
    app,
    'PUT /api/portal/announcements/:id',
    'announcements',
    { input: announcementInput.partial() },
    async ({ id, body, ward }) => {
      only(await db.update(announcements).set(changes(body)).where(inWard(announcements, ward, eq(announcements.id, id))).returning())
      return ok
    },
  )
  leaderRoute(app, 'DELETE /api/portal/announcements/:id', 'announcements', {}, async ({ id, ward }) => {
    only(await db.delete(announcements).where(inWard(announcements, ward, eq(announcements.id, id))).returning())
    return ok
  })

  // Calendar
  const checkTimes = (startTime?: string | null, endTime?: string | null) => {
    if (!endTime) return
    if (!startTime) throw badRequest('Add a start time, or clear the end time.')
    if (endTime.slice(0, 5) <= startTime.slice(0, 5)) throw badRequest('The end time must be after the start time.')
  }
  leaderRoute(app, 'GET /api/portal/events', 'events', {}, ({ ward }) =>
    db.select().from(events).where(inWard(events, ward)).orderBy(asc(events.date), asc(events.startTime), asc(events.id)),
  )
  leaderRoute(app, 'POST /api/portal/events', 'events', { input: eventInput }, async ({ body, ward }) => {
    checkTimes(body.startTime, body.endTime)
    const [row] = await db.insert(events).values({ ...body, wardId: ward.id }).returning()
    return row
  })
  leaderRoute(app, 'PUT /api/portal/events/:id', 'events', { input: eventInput.partial() }, async ({ id, body, ward }) => {
    if (body.startTime !== undefined || body.endTime !== undefined) {
      const saved = only(await db.select().from(events).where(inWard(events, ward, eq(events.id, id))))
      checkTimes(
        body.startTime === undefined ? saved.startTime : body.startTime,
        body.endTime === undefined ? saved.endTime : body.endTime,
      )
    }
    only(await db.update(events).set(changes(body)).where(inWard(events, ward, eq(events.id, id))).returning())
    return ok
  })
  leaderRoute(app, 'DELETE /api/portal/events/:id', 'events', {}, async ({ id, ward }) => {
    only(await db.delete(events).where(inWard(events, ward, eq(events.id, id))).returning())
    return ok
  })

  // Sacrament programs
  leaderRoute(app, 'GET /api/portal/sacrament', 'sacrament', {}, ({ ward }) =>
    db.select().from(sacramentPrograms).where(inWard(sacramentPrograms, ward)).orderBy(desc(sacramentPrograms.date), desc(sacramentPrograms.id)),
  )
  leaderRoute(app, 'POST /api/portal/sacrament', 'sacrament', { input: sacramentInput }, async ({ body, ward }) => {
    const [row] = await db.insert(sacramentPrograms).values({ ...body, wardId: ward.id }).returning()
    return row
  })
  leaderRoute(
    app,
    'PUT /api/portal/sacrament/:id',
    'sacrament',
    { input: sacramentInput.partial() },
    async ({ id, body, ward }) => {
      only(await db.update(sacramentPrograms).set(changes(body)).where(inWard(sacramentPrograms, ward, eq(sacramentPrograms.id, id))).returning())
      return ok
    },
  )
  leaderRoute(app, 'DELETE /api/portal/sacrament/:id', 'sacrament', {}, async ({ id, ward }) => {
    only(await db.delete(sacramentPrograms).where(inWard(sacramentPrograms, ward, eq(sacramentPrograms.id, id))).returning())
    return ok
  })

  // Members and the surveys waiting to become members
  const { calling: _oldCalling, textConsentAt: _at, textConsentSource: _source, textConsentBy: _by, ...memberColumns } = getTableColumns(members)
  leaderRoute(app, 'GET /api/portal/members', 'members', {}, async ({ ward }) => {
    const [people, callings] = await Promise.all([
      db
        .select({
          ...memberColumns,
          agreed: isSignedUp(ward, members.mobile),
          optedOut: stoppedAll(['executive_secretary'], members.mobile),
        })
        .from(members)
        .where(inWard(members, ward))
        .orderBy(asc(members.name)),
      callingsByMember(ward),
    ])
    return people.map((person) => ({ ...person, callings: callings.get(person.id) ?? [] }))
  })
  leaderRoute(app, 'POST /api/portal/members', 'members', { input: memberInput }, async ({ body, ward }) => {
    const [row] = await db
      .insert(members)
      .values({ ...body, wardId: ward.id, mobile: toMobile(body.phone) })
      .returning(memberColumns)
    await linkThreads(ward, [row.mobile])
    return row
  })
  leaderRoute(app, 'POST /api/portal/members/import', 'members', { input: memberImportInput }, async ({ body, user, ward }) => {
    // Compared again here, in case someone was added since the preview, or this is a second try after a lost answer.
    const listed = await db
      .select({ id: members.id, name: members.name, phone: members.phone, email: members.email })
      .from(members)
      .where(inWard(members, ward))
    const matches = matchMembers(body.members, listed)
    const adding = body.members.flatMap(({ notTheSameAs = [], calling, ...member }, index) => {
      const match = matches[index]
      const add =
        match.status === 'new' ||
        (match.status === 'check' && match.alike.every(({ member: { id } }) => notTheSameAs.includes(id)))
      const row = { ...member, wardId: ward.id, mobile: toMobile(member.phone) }
      return add ? [{ row, calling: can(user.role, 'leaders') ? (calling ?? null) : null }] : []
    })
    await addWithCallings(ward, adding)
    await linkThreads(ward, body.members.flatMap(({ phone }) => toMobile(phone) ?? []))
    return { added: adding.length, skipped: body.members.length - adding.length }
  })
  leaderRoute(
    app,
    'PUT /api/portal/members/:id',
    'members',
    { input: memberInput.partial() },
    async ({ id, body, ward }) => {
      changes(body)
      const old = only(await db.select().from(members).where(inWard(members, ward, eq(members.id, id))))
      const { mobile } = only(
        await db
          .update(members)
          .set({ ...body, mobile: toMobile(body.phone === undefined ? old.phone : body.phone) })
          .where(inWard(members, ward, eq(members.id, id)))
          .returning({ mobile: members.mobile }),
      )
      if (mobile !== old.mobile) await linkThreads(ward, [mobile])
      // Their callings go by the name on the list.
      if (body.name) await db.update(leaders).set({ name: body.name }).where(inWard(leaders, ward, eq(leaders.memberId, id)))
      return ok
    },
  )
  // Also leaves their callings vacant, and deletes their survey answers and texts, so nothing about them is left behind.
  leaderRoute(app, 'DELETE /api/portal/members/:id', 'members', {}, async ({ id, ward }) => {
    only(await db.select({ id: members.id }).from(members).where(inWard(members, ward, eq(members.id, id))))
    // First, because it refuses if people are still coming to meet them.
    await release(ward, await db.select({ id: leaders.id, name: leaders.name }).from(leaders).where(inWard(leaders, ward, eq(leaders.memberId, id))))
    await stopTextsFor(id)
    const surveys = await db
      .select({ photoUrl: surveyResponses.photoUrl })
      .from(surveyResponses)
      .where(inWard(surveyResponses, ward, eq(surveyResponses.memberId, id)))
    const member = only(await db.delete(members).where(inWard(members, ward, eq(members.id, id))).returning())
    for (const url of new Set([member.photoUrl, ...surveys.map((s) => s.photoUrl)])) await removeUnusedUpload(url)
    return ok
  })
  leaderRoute(app, 'GET /api/portal/surveys', 'members', {}, ({ ward }) =>
    db.select().from(surveyResponses).where(inWard(surveyResponses, ward)).orderBy(desc(surveyResponses.createdAt)),
  )
  leaderRoute(app, 'POST /api/portal/surveys/:id/add', 'members', {}, async ({ id, ward }) => {
    const { payload, photoUrl } = only(await db.select().from(surveyResponses).where(inWard(surveyResponses, ward, eq(surveyResponses.id, id))))
    // One statement, so two leaders clicking at once can't add the person twice.
    const result = await db.execute(sql`
      WITH survey AS (
        UPDATE survey_responses SET status = 'added'
        WHERE id = ${id} AND ward_id = ${ward.id} AND status = 'pending' RETURNING id
      )
      INSERT INTO members (
        ward_id, name, phone, email, birthday, photo_url, gender, organization, mobile
      )
      SELECT ${ward.id}::int, ${payload.fullName}, ${payload.phone ?? null}, ${payload.email ?? null},
             ${payload.birthday ?? null}, ${photoUrl}, ${payload.gender ?? null},
             ${organizationFor(payload.gender)}, ${toMobile(payload.phone)}
      FROM survey RETURNING id
    `)
    const [member] = rowsOf<{ id: number }>(result)
    if (!member) throw conflict('Someone already added this person.')
    await db.update(surveyResponses).set({ memberId: member.id }).where(inWard(surveyResponses, ward, eq(surveyResponses.id, id)))
    await linkThreads(ward, [toMobile(payload.phone)])
    return ok
  })
  leaderRoute(app, 'DELETE /api/portal/surveys/:id', 'members', {}, async ({ id, ward }) => {
    const survey = only(await db.delete(surveyResponses).where(inWard(surveyResponses, ward, eq(surveyResponses.id, id))).returning())
    await removeUnusedUpload(survey.photoUrl)
    return ok
  })

  // Home evening groups
  leaderRoute(app, 'GET /api/portal/hegroups', 'members', {}, async ({ ward }) => {
    const [groups, people] = await Promise.all([
      db.select().from(heGroups).where(inWard(heGroups, ward)).orderBy(asc(heGroups.name)),
      db.select().from(heGroupMembers).where(inWard(heGroupMembers, ward)).orderBy(desc(heGroupMembers.isLeader), asc(heGroupMembers.name)),
    ])
    return groups.map((group) => ({ ...group, members: people.filter((p) => p.groupId === group.id) }))
  })
  leaderRoute(app, 'POST /api/portal/hegroups', 'members', { input: heGroupInput }, async ({ body, ward }) => {
    const [row] = await db.insert(heGroups).values({ ...body, wardId: ward.id }).returning()
    return row
  })
  leaderRoute(app, 'DELETE /api/portal/hegroups/:id', 'members', {}, async ({ id, ward }) => {
    only(await db.delete(heGroups).where(inWard(heGroups, ward, eq(heGroups.id, id))).returning())
    return ok
  })
  leaderRoute(
    app,
    'POST /api/portal/hegroups/:id/members',
    'members',
    { input: heGroupMemberInput },
    async ({ id, body, ward }) => {
      only(await db.select({ id: heGroups.id }).from(heGroups).where(inWard(heGroups, ward, eq(heGroups.id, id))))
      const [row] = await db.insert(heGroupMembers).values({ ...body, wardId: ward.id, groupId: id }).returning()
      return row
    },
  )
  leaderRoute(app, 'DELETE /api/portal/hegroup-members/:id', 'members', {}, async ({ id, ward }) => {
    only(await db.delete(heGroupMembers).where(inWard(heGroupMembers, ward, eq(heGroupMembers.id, id))).returning())
    return ok
  })

  // Photo review
  leaderRoute(app, 'GET /api/portal/photos', 'photos', {}, ({ ward }) =>
    db.select().from(photos).where(inWard(photos, ward)).orderBy(asc(photos.approved), desc(photos.createdAt)),
  )
  leaderRoute(app, 'POST /api/portal/photos/:id/approve', 'photos', {}, async ({ id, ward }) => {
    only(await db.update(photos).set({ approved: true }).where(inWard(photos, ward, eq(photos.id, id))).returning())
    return ok
  })
  leaderRoute(app, 'DELETE /api/portal/photos/:id', 'photos', {}, async ({ id, ward }) => {
    const photo = only(await db.delete(photos).where(inWard(photos, ward, eq(photos.id, id))).returning())
    await removeUnusedUpload(photo.url)
    return ok
  })

  // Prayer list
  leaderRoute(app, 'GET /api/portal/prayers', 'prayers', {}, ({ ward }) =>
    db.select().from(prayerRequests).where(inWard(prayerRequests, ward)).orderBy(desc(prayerRequests.createdAt)),
  )
  leaderRoute(app, 'DELETE /api/portal/prayers/:id', 'prayers', {}, async ({ id, ward }) => {
    only(await db.delete(prayerRequests).where(inWard(prayerRequests, ward, eq(prayerRequests.id, id))).returning())
    return ok
  })

  // Signups. Leaders remove date nights and rides through the public delete routes.
  leaderRoute(app, 'GET /api/portal/signups', 'signups', {}, async ({ ward }) => {
    const [musical, rsvps, responses, nights, nightSignups, rideRows, rideNames] = await Promise.all([
      db.select().from(musicalSignups).where(inWard(musicalSignups, ward)).orderBy(desc(musicalSignups.createdAt)),
      db.select().from(rsvpEvents).where(inWard(rsvpEvents, ward)).orderBy(desc(rsvpEvents.open), desc(rsvpEvents.id)),
      db.select().from(rsvpResponses).where(inWard(rsvpResponses, ward)).orderBy(asc(rsvpResponses.id)),
      db.select().from(dateNights).where(inWard(dateNights, ward)).orderBy(desc(dateNights.createdAt)),
      db.select().from(dateNightSignups).where(inWard(dateNightSignups, ward)).orderBy(asc(dateNightSignups.id)),
      db.select().from(rides).where(inWard(rides, ward)).orderBy(desc(rides.createdAt)),
      db.select().from(rideSignups).where(inWard(rideSignups, ward)).orderBy(asc(rideSignups.id)),
    ])
    return {
      musical,
      rsvps: rsvps.map((event) => ({ ...event, responses: responses.filter((r) => r.eventId === event.id) })),
      dateNights: nights.map(({ manageToken: _token, ...night }) => ({
        ...night,
        signups: nightSignups.filter((s) => s.dateNightId === night.id),
      })),
      rides: rideRows.map(({ manageToken: _token, ...ride }) => ({
        ...ride,
        signups: rideNames.filter((s) => s.rideId === ride.id),
      })),
    }
  })
  leaderRoute(app, 'DELETE /api/portal/musical/:id', 'signups', {}, async ({ id, ward }) => {
    only(await db.delete(musicalSignups).where(inWard(musicalSignups, ward, eq(musicalSignups.id, id))).returning())
    return ok
  })
  leaderRoute(app, 'POST /api/portal/rsvp', 'signups', { input: rsvpEventInput }, async ({ body, ward }) => {
    const [row] = await db.insert(rsvpEvents).values({ ...body, wardId: ward.id }).returning()
    return row
  })
  leaderRoute(app, 'PUT /api/portal/rsvp/:id', 'signups', { input: rsvpEventInput.partial() }, async ({ id, body, ward }) => {
    only(await db.update(rsvpEvents).set(changes(body)).where(inWard(rsvpEvents, ward, eq(rsvpEvents.id, id))).returning())
    return ok
  })
  leaderRoute(app, 'DELETE /api/portal/rsvp/:id', 'signups', {}, async ({ id, ward }) => {
    only(await db.delete(rsvpEvents).where(inWard(rsvpEvents, ward, eq(rsvpEvents.id, id))).returning())
    return ok
  })
}
