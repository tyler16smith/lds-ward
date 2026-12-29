import { and, asc, desc, eq, gte, sql } from 'drizzle-orm'
import type { Hono } from 'hono'
import { listInput, listTestInput, repeatInput, skipInput } from '../../shared/inputs.ts'
import { presidencyOf } from '../../shared/permissions.ts'
import { canSendList, fillIn, hasBooked, hasLink, LIST_HOURS, repeatStart, senderOf, whoGetsRepeat, whyNotNextOn } from '../../shared/outreach.ts'
import { NO_TEXT_REASONS, numberForList, numbersOf, whyNoText } from '../../shared/texting.ts'
import { wardToday } from '../../shared/time.ts'
import { db, rowsOf } from '../db.ts'
import { badRequest, conflict, only, unavailable } from '../http.ts'
import {
  bookingsByMember,
  chosenMembers,
  directoryOf,
  isWaiting,
  membersToText,
  recipientsOf,
  sendBatch,
  waitingCounts,
  whyListHeld,
} from '../outreach.ts'
import { whyHeld } from '../pauses.ts'
import { ownTypes, type Presidency } from '../presidency.ts'
import { linkStart, shortLink } from '../links.ts'
import { dateAfter } from '../repeats.ts'
import { leaderRoute } from '../route.ts'
import { appointmentTypes, events, outreach, outreachRecipients, outreachRepeats, portalUsers } from '../schema.ts'
import { authorName, sendText } from '../texting.ts'
import { SHORT_LENGTH } from '../tokens.ts'
import { textingMode, whyNotInTest } from '../sms.ts'
import { inWard, smsNameOf, type Ward } from '../ward.ts'
import { FREEFORM_OFF, freeformAllowed, mayGo, prepare } from '../writing.ts'

const ok = { ok: true } as const
const ONCE = 'A text about one event or date can’t repeat.'

const lists = () =>
  db
    .select({
      id: outreach.id,
      body: outreach.body,
      typeId: outreach.typeId,
      audience: outreach.audience,
      createdAt: outreach.createdAt,
      createdBy: outreach.createdBy,
      page: outreach.page,
      category: outreach.category,
      template: outreach.template,
      templateVersion: outreach.templateVersion,
      edited: outreach.edited,
      linksOff: outreach.linksOff,
      organization: outreach.organization,
      typeName: appointmentTypes.name,
      authorName: portalUsers.name,
      automatic: sql<boolean>`${outreach.repeatId} IS NOT NULL`,
    })
    .from(outreach)
    .leftJoin(appointmentTypes, eq(appointmentTypes.id, outreach.typeId))
    .leftJoin(portalUsers, eq(portalUsers.id, outreach.createdBy))

/** A presidency's own lists, or every list for the bishopric and secretaries. */
const ownLists = (ward: Ward, presidency: Presidency) =>
  inWard(outreach, ward, presidency ? eq(outreach.organization, presidency) : undefined)

const listById = async (ward: Ward, id: number, presidency: Presidency) =>
  only(await lists().where(and(eq(outreach.id, id), ownLists(ward, presidency))), 'That list no longer exists.')

/** The same, for lists that repeat. */
const ownRepeats = (ward: Ward, presidency: Presidency) =>
  inWard(outreachRepeats, ward, presidency ? eq(outreachRepeats.organization, presidency) : undefined)

const repeatById = async (ward: Ward, id: number, presidency: Presidency) =>
  only(
    await db.select().from(outreachRepeats).where(and(eq(outreachRepeats.id, id), ownRepeats(ward, presidency))),
    'That list doesn’t repeat anymore.',
  )

/** Every repeating list, soonest first, with who would get it today. */
async function repeatsFor(ward: Ward, presidency: Presidency) {
  const rows = await db
    .select({ repeat: outreachRepeats, typeName: appointmentTypes.name, typeSlug: appointmentTypes.slug, authorName: portalUsers.name })
    .from(outreachRepeats)
    .leftJoin(appointmentTypes, eq(appointmentTypes.id, outreachRepeats.typeId))
    .leftJoin(portalUsers, eq(portalUsers.id, outreachRepeats.createdBy))
    .where(ownRepeats(ward, presidency))
    .orderBy(asc(outreachRepeats.nextOn), asc(outreachRepeats.id))
  // By the presidency each belongs to, not the reader's, because that's who it goes out for.
  const owners = [...new Set(rows.map((r) => r.repeat.organization))]
  const directories = new Map(await Promise.all(owners.map(async (owner) => [owner, await directoryOf(ward, owner)] as const)))
  return rows.map(({ repeat, ...names }) => {
    const { people, groups } = directories.get(repeat.organization)!
    const { id, body, template, audience, months, week, startsOn, nextOn } = repeat
    return {
      ...{ id, body, template, audience, months, week, startsOn, nextOn },
      ...names,
      afterNext: dateAfter(repeat),
      people: whoGetsRepeat(people, groups, repeat.rule, repeat.typeId, senderOf(repeat)).length,
    }
  })
}

const typeById = async (ward: Ward, id: number, presidency: Presidency) =>
  only(
    await db.select().from(appointmentTypes).where(and(eq(appointmentTypes.id, id), ownTypes(ward, presidency))),
    'That appointment type no longer exists.',
  )

function mustBeOn(ward: Ward) {
  if (textingMode(ward) === 'off') throw unavailable('Texting isn’t set up yet.')
}

/** What the page needs to write a list for the bishopric, or for a presidency. */
async function directoryFor(ward: Ward, presidency: Presidency, author: string | null) {
  const [directory, types, upcoming] = await Promise.all([
    directoryOf(ward, presidency),
    db
      .select({ id: appointmentTypes.id, slug: appointmentTypes.slug, name: appointmentTypes.name })
      .from(appointmentTypes)
      .where(ownTypes(ward, presidency))
      .orderBy(asc(appointmentTypes.id)),
    db
      .select({ id: events.id, title: events.title, date: events.date, startTime: events.startTime })
      .from(events)
      .where(inWard(events, ward, gte(events.date, wardToday())))
      .orderBy(asc(events.date), asc(events.startTime), asc(events.id)),
  ])
  return {
    mode: textingMode(ward),
    smsName: smsNameOf(ward),
    author,
    freeform: freeformAllowed(),
    linkStart: linkStart(),
    tokenLength: SHORT_LENGTH,
    types,
    events: upcoming,
    ...directory,
  }
}

export function registerOutreachRoutes(app: Hono) {
  leaderRoute(app, 'GET /api/portal/outreach', 'messages', {}, async ({ user, ward }) => {
    const presidency = presidencyOf(user.role)
    const [rows, counts, recipients, people, repeats] = await Promise.all([
      lists().where(ownLists(ward, presidency)).orderBy(desc(outreach.id)),
      waitingCounts(ward),
      db.select({ outreachId: outreachRecipients.outreachId, memberId: outreachRecipients.memberId })
        .from(outreachRecipients)
        .where(inWard(outreachRecipients, ward)),
      membersToText(ward, numbersOf(presidency)),
      repeatsFor(ward, presidency),
    ])
    const booked = await bookingsByMember(ward, people, presidency)
    return {
      mode: textingMode(ward),
      repeats,
      lists: rows.map(({ createdBy: _createdBy, organization: _organization, templateVersion: _version, ...list }) => {
        const { typeId, createdAt } = list
        const count = counts.find((c) => c.outreachId === list.id)
        return {
          ...list,
          people: count?.people ?? 0,
          waiting: count?.waiting ?? 0,
          booked:
            typeId === null
              ? 0
              : recipients.filter(
                  (r) => r.outreachId === list.id && hasBooked({ booked: booked.get(r.memberId) ?? [] }, typeId, createdAt),
                ).length,
        }
      }),
    }
  })

  // Before the route with an :id, which would also match this path.
  leaderRoute(app, 'GET /api/portal/outreach/people', 'messages', {}, async ({ user, ward }) => {
    return directoryFor(ward, presidencyOf(user.role), user.name)
  })

  leaderRoute(app, 'GET /api/portal/outreach/:id', 'messages', {}, async ({ id, user, ward }) => {
    const presidency = presidencyOf(user.role)
    const { createdBy: _createdBy, organization: _organization, templateVersion: _version, ...list } = await listById(ward, id, presidency)
    return { ...list, mode: textingMode(ward), recipients: await recipientsOf(ward, list, presidency) }
  })

  // Saves who it's for. Nobody is texted until the page asks for the first batch.
  leaderRoute(app, 'POST /api/portal/outreach', 'messages', { input: listInput }, async ({ body, user, ward }) => {
    mustBeOn(ward)
    if (!canSendList()) throw conflict(LIST_HOURS)
    const presidency = presidencyOf(user.role)
    const type = body.typeId ? await typeById(ward, body.typeId, presidency) : null
    const message = await prepare(ward, presidency, body, type, user.name)
    const held = await whyHeld({ ward, group: senderOf({ ...message, organization: presidency }).group, leaders: [user.id] }, user.id, body.memberIds.length)
    if (held) throw conflict(held)
    const { repeat } = body
    if (repeat && (body.eventId || body.date)) throw badRequest(ONCE)
    if (repeat?.notBooked) await typeById(ward, repeat.notBooked, presidency)
    const today = wardToday()
    const badDate = repeat && whyNotNextOn(repeat.nextOn, repeat.week, today)
    if (badDate) throw badRequest(badDate)
    const chosen = chosenMembers(ward, presidency, body.memberIds)
    // One statement, so a list is never saved without its people, or its repeat saved twice.
    const result = await db.execute(sql`
      WITH list AS (
        INSERT INTO outreach (ward_id, request_key, body, type_id, page, category, template, template_version, edited, audience, created_by, organization)
        SELECT ${ward.id}::int, ${body.requestKey}::text, ${message.body}::text, ${message.typeId}::int, ${message.page}::text, ${message.category}::text,
          ${message.template}::text, ${message.templateVersion}::int, ${message.edited}::boolean, ${body.audience}::text, ${user.id}::int, ${presidency}::text
        WHERE EXISTS (SELECT 1 FROM ${chosen})
        ON CONFLICT (request_key) DO NOTHING RETURNING *
      ), people AS (
        INSERT INTO outreach_recipients (ward_id, outreach_id, member_id, token)
        SELECT m.ward_id, list.id, m.id, c.token FROM list, ${chosen} ORDER BY m.name, m.id
      ), repeats AS (
        INSERT INTO outreach_repeats (ward_id, body, type_id, page, category, template, template_version, edited, audience, rule, months, week, starts_on, next_on, created_by, organization)
        SELECT ward_id, body, type_id, page, category, template, template_version, edited, r.audience, r.rule, r.months, r.week, r.starts_on, r.next_on, created_by, organization
        FROM list, jsonb_to_record(${JSON.stringify(
          repeat
            ? {
                audience: repeat.audience,
                rule: { who: repeat.who, changed: repeat.changed, notBooked: repeat.notBooked, withinDays: repeat.withinDays },
                months: repeat.months,
                week: repeat.week,
                starts_on: repeatStart(today, repeat.months, repeat.week, repeat.nextOn),
                next_on: repeat.nextOn,
              }
            : {},
        )}::text::jsonb) AS r(audience text, rule jsonb, months int, week int, starts_on date, next_on date)
        WHERE r.months IS NOT NULL
      )
      SELECT id FROM list
    `)
    const [made] = rowsOf<{ id: number }>(result)
    if (made) return { id: made.id }
    const [same] = await db.select({ id: outreach.id }).from(outreach).where(inWard(outreach, ward, eq(outreach.requestKey, body.requestKey)))
    if (!same) throw badRequest('Those members no longer exist. Reload the page and try again.')
    return same
  })

  // Goes to someone who agreed to texts, like any other. The link is the ordinary one, since it isn't an invitation.
  leaderRoute(app, 'POST /api/portal/outreach/test', 'messages', { input: listTestInput }, async ({ body, user, ward }) => {
    mustBeOn(ward)
    const presidency = presidencyOf(user.role)
    const person = (await membersToText(ward, numbersOf(presidency))).find(
      (m) => m.id === body.memberId && (!presidency || m.organization === presidency),
    )
    const { name, mobile, ...rest } = only(person ? [person] : [], 'That member no longer exists.')
    const reason = whyNoText({ ...rest, mobile }) ?? whyNotInTest(ward, mobile)
    if (reason || !mobile) throw conflict(`You can’t text them: ${NO_TEXT_REASONS[reason ?? 'unreadable']}.`)
    const type = body.typeId ? await typeById(ward, body.typeId, presidency) : null
    const { page, typeId, body: words, ...used } = await prepare(ward, presidency, body, type, user.name)
    const path = type ? `/appt?type=${type.slug}` : page
    const link = path && hasLink(words) ? await shortLink(ward, path) : undefined
    const group = numberForList(presidency, typeId)
    const held = await whyHeld({ ward, group, leaders: [user.id] }, user.id)
    if (held) throw conflict(held)
    const status = await sendText({
      ward,
      mobile,
      body: fillIn(words, { name, link }),
      kind: 'person',
      ...used,
      authorId: user.id,
      organization: presidency,
      group,
    })
    if (status === null) throw conflict(`You can’t text them: ${NO_TEXT_REASONS.turned_off}.`)
    if (status !== 'queued' && status !== 'sent' && status !== 'delivered' && status !== 'simulated') {
      throw unavailable('The test didn’t go out. Open their conversation under Messages to see why.')
    }
    return ok
  })

  leaderRoute(app, 'POST /api/portal/outreach/:id/continue', 'messages', {}, async ({ id, user, ward }) => {
    const list = await listById(ward, id, presidencyOf(user.role))
    mustBeOn(ward)
    if (!mayGo({ kind: 'list', ...list })) throw conflict(FREEFORM_OFF)
    if (!canSendList()) throw conflict(LIST_HOURS)
    const held = await whyListHeld(ward, list, user.id)
    if (held) throw conflict(held)
    const sent = await sendBatch(ward, list)
    // Something was paused partway, or that was the last text for today. Say so, instead of blaming Bird.
    const now = sent.waiting > 0 && (await whyListHeld(ward, list, user.id))
    if (now) throw conflict(now)
    return sent
  })

  // For a mistake noticed partway. Texts that already went can't be taken back.
  leaderRoute(app, 'POST /api/portal/outreach/:id/stop', 'messages', {}, async ({ id, user, ward }) => {
    await listById(ward, id, presidencyOf(user.role))
    await db
      .update(outreachRecipients)
      .set({ status: 'skipped', skipReason: 'stopped' })
      .where(inWard(outreachRecipients, ward, eq(outreachRecipients.outreachId, id), isWaiting))
    return ok
  })

  // For a link that shouldn't have gone out. It stops working for everyone on the list.
  leaderRoute(app, 'DELETE /api/portal/outreach/:id/links', 'messages', {}, async ({ id, user, ward }) => {
    await listById(ward, id, presidencyOf(user.role))
    await db.update(outreach).set({ linksOff: true }).where(inWard(outreach, ward, eq(outreach.id, id)))
    return ok
  })

  leaderRoute(app, 'POST /api/portal/outreach/repeats/:id/skip', 'messages', { input: skipInput }, async ({ id, body, user, ward }) => {
    const repeat = await repeatById(ward, id, presidencyOf(user.role))
    // Nothing happens if someone else skipped it first, or it just went out.
    const [skipped] = await db
      .update(outreachRepeats)
      .set({ nextOn: dateAfter(repeat) })
      .where(inWard(outreachRepeats, ward, eq(outreachRepeats.id, id), eq(outreachRepeats.nextOn, body.nextOn)))
      .returning({ id: outreachRepeats.id })
    if (!skipped) throw conflict('The next date already changed. Reload the page to see it.')
    return ok
  })

  leaderRoute(app, 'GET /api/portal/outreach/repeats/:id', 'messages', {}, async ({ id: repeatId, user, ward }) => {
    const repeat = await repeatById(ward, repeatId, presidencyOf(user.role))
    const { id, body, typeId, page, category, template, edited, rule, months, week, startsOn, nextOn, organization } = repeat
    return {
      repeat: { id, body, typeId, page, category, template, edited, rule, months, week, startsOn, nextOn, organization },
      directory: await directoryFor(ward, organization, await authorName(ward, repeat.createdBy)),
    }
  })

  leaderRoute(app, 'PUT /api/portal/outreach/repeats/:id', 'messages', { input: repeatInput }, async ({ id, body: input, user, ward }) => {
    const { startsOn, organization, createdBy } = await repeatById(ward, id, presidencyOf(user.role))
    const { typeId, audience, who, changed, notBooked, withinDays, months, week, nextOn, was } = input
    // It still goes out for the same presidency, so it keeps to that one's appointment types.
    const type = typeId ? await typeById(ward, typeId, organization) : null
    if (notBooked) await typeById(ward, notBooked, organization)
    if (input.eventId || input.date) throw badRequest(ONCE)
    const message = await prepare(ward, organization, input, type, await authorName(ward, createdBy))
    const badDate = whyNotNextOn(nextOn, week, wardToday())
    if (badDate) throw badRequest(badDate)
    const [saved] = await db
      .update(outreachRepeats)
      .set({
        ...message,
        ...{ audience, months, week, nextOn },
        rule: { who, changed, notBooked, withinDays },
        startsOn: repeatStart(startsOn, months, week, nextOn),
      })
      .where(inWard(outreachRepeats, ward, eq(outreachRepeats.id, id), eq(outreachRepeats.nextOn, was)))
      .returning({ id: outreachRepeats.id })
    if (!saved) throw conflict('The next date already changed. Reload the page to see it.')
    return ok
  })

  leaderRoute(app, 'DELETE /api/portal/outreach/repeats/:id', 'messages', {}, async ({ id, user, ward }) => {
    await repeatById(ward, id, presidencyOf(user.role))
    await db.delete(outreachRepeats).where(inWard(outreachRepeats, ward, eq(outreachRepeats.id, id)))
    return ok
  })
}
