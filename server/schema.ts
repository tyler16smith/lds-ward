import {
  type AnyPgColumn,
  boolean,
  check,
  date as calendarDate,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import type { Role } from '../shared/permissions.ts'
import { VACANT, type Area } from '../shared/callings.ts'
import type { SurveyPayload } from '../shared/inputs.ts'
import type { AnswerKind, BuiltIn } from '../shared/survey.ts'
import type { RepeatRule, SkipReason } from '../shared/outreach.ts'
import type { TemplateKey } from '../shared/templates.ts'
import type { Gender, NumberGroup, ReportReason, Organization, TextCategory, TextStatus } from '../shared/texting.ts'

// Change a table here, then run `npm run db:generate` and commit the migration.
// Never edit a migration that has already been merged.

/** Every ward on the site. Each one's pages are at /<slug>. */
export const wards = pgTable(
  'wards',
  {
    id: serial('id').primaryKey(),
    // Always has a hyphen, so it can't be mistaken for a page. See shared/wards.ts.
    slug: text('slug').notNull().unique(),
    // Whether Tyler said it may text. Anyone can start a ward, so it's off until then.
    texting: boolean('texting').notNull().default(false),
    // What its texts call it, like "Orchard 7th". Tyler approves each one, so nobody can text as someone else.
    smsName: text('sms_name'),
    // A name its leaders asked for. Also how a ward asks for texting.
    smsNameWanted: text('sms_name_wanted'),
    // Tyler paused its texts then. Unlike turning texting off, texts that are waiting go out later. See server/pauses.ts.
    textsPausedAt: timestamp('texts_paused_at', { withTimezone: true }),
    // Whether the front page shows it. A ward that signed itself up isn't, because anyone could make up a name.
    listed: boolean('listed').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check('wards_sms_name', sql`NOT ${table.texting} OR ${table.smsName} IS NOT NULL`),
    check('wards_sms_name_length', sql`length(${table.smsName}) BETWEEN 1 AND 20`),
  ],
)

/** Addresses a ward used to have. Links to them still work, and no other ward can take one. */
export const wardOldSlugs = pgTable('ward_old_slugs', {
  slug: text('slug').primaryKey(),
  wardId: integer('ward_id')
    .notNull()
    .references(() => wards.id),
})

/**
 * The ward a row belongs to. Every query on a table with this has to ask for one ward: see inWard().
 * The database also refuses a link from one ward's row to another's, like an appointment with another
 * ward's leader. Those rules are in the wards migration, because Drizzle can't describe them.
 */
const wardId = () =>
  integer('ward_id')
    .notNull()
    .references(() => wards.id)

/** What a ward's leaders can change about its site. The id is the ward's. */
export const settings = pgTable('settings', {
  id: integer('id')
    .primaryKey()
    .references(() => wards.id),
  wardName: text('ward_name').notNull(),
  // For the menu, where the whole name doesn't fit.
  shortName: text('short_name').notNull(),
  city: text('city').notNull(),
  // The temple nearby, for the link to temple appointments.
  temple: text('temple'),
  stakeName: text('stake_name').notNull(),
  tagline: text('tagline').notNull(),
  sacramentTime: text('sacrament_time').notNull(),
  secondHourTime: text('second_hour_time').notNull(),
  address: text('address').notNull(),
  mapsQuery: text('maps_query').notNull(),
  groupmeUrl: text('groupme_url'),
  welcomeLetter: text('welcome_letter').notNull(),
  semester: text('semester').notNull().default('Winter 2027'),
  // The survey's built-in questions this ward doesn't ask.
  surveyOff: jsonb('survey_off').$type<BuiltIn[]>().notNull().default([]),
})

/**
 * Every calling in the ward, one row for each person who holds one. `name` is VACANT while nobody does.
 * A row belongs to one person: to give the calling to someone else, release() makes a new row, so the next
 * person never gets the last one's appointments, hours or calendar.
 */
export const leaders = pgTable('leaders', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  name: text('name').notNull().default(VACANT),
  // The member this is, if they're on the list. The name then follows theirs.
  memberId: integer('member_id').references((): AnyPgColumn => members.id, { onDelete: 'set null' }),
  calling: text('calling').notNull(),
  // Only sorts the list of callings. `organization` below is what gives access.
  area: text('area').$type<Area>().notNull().default('other'),
  // Whether the public sees it. Most callings are only for leaders.
  listed: boolean('listed').notNull().default(false),
  // When they were sustained.
  since: calendarDate('since', { mode: 'string' }),
  phone: text('phone'),
  email: text('email'),
  bio: text('bio'),
  sortOrder: integer('sort_order').notNull().default(0),
  featured: boolean('featured').notNull().default(false),
  // Phone and email stay private until the leader agrees to publish them.
  contactPublic: boolean('contact_public').notNull().default(false),
  takesAppointments: boolean('takes_appointments').notNull().default(false),
  breakMinutes: integer('break_minutes').notNull().default(0),
  // The presidency they serve in. Its accounts see this leader's appointments.
  organization: text('organization').$type<Organization>(),
}, (table) => [uniqueIndex('leaders_ward').on(table.wardId, table.id), index('leaders_member').on(table.memberId)])

/** When a leader usually meets with people. Clock times are Mountain Time, and weekday 0 is Sunday. */
export const leaderHours = pgTable('leader_hours', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  leaderId: integer('leader_id')
    .notNull()
    .references(() => leaders.id, { onDelete: 'cascade' }),
  weekday: integer('weekday').notNull(),
  starts: time('starts').notNull(),
  ends: time('ends').notNull(),
}, (table) => [uniqueIndex('leader_hours_ward').on(table.wardId, table.id)])

/** One date that differs from the weekly hours. "Closed" with no times is the whole day. */
export const leaderDateChanges = pgTable('leader_date_changes', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  leaderId: integer('leader_id')
    .notNull()
    .references(() => leaders.id, { onDelete: 'cascade' }),
  date: calendarDate('date', { mode: 'string' }).notNull(),
  kind: text('kind').$type<'closed' | 'extra'>().notNull(),
  starts: time('starts'),
  ends: time('ends'),
}, (table) => [uniqueIndex('leader_date_changes_ward').on(table.wardId, table.id)])

export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  body: text('body').notNull(),
  isNew: boolean('is_new').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
}, (table) => [uniqueIndex('announcements_ward').on(table.wardId, table.id)])

export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  // Wall-clock date and time in Mountain Time. No start time means "time TBD".
  date: calendarDate('date', { mode: 'string' }).notNull(),
  startTime: time('start_time'),
  // Optional, and always later the same day.
  endTime: time('end_time'),
  title: text('title').notNull(),
  location: text('location'),
  // Set for homes and apartments. The public site then hides the location.
  locationPrivate: boolean('location_private').notNull().default(false),
  description: text('description'),
  organization: text('organization'),
}, (table) => [uniqueIndex('events_ward').on(table.wardId, table.id)])

export const appointmentTypes = pgTable('appointment_types', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  minutes: integer('minutes').notNull().default(30),
  // An unlisted type is left off the site but still works from its link.
  listed: boolean('listed').notNull().default(true),
}, (table) => [
  uniqueIndex('appointment_types_ward').on(table.wardId, table.id),
  uniqueIndex('appointment_types_ward_slug').on(table.wardId, table.slug),
])

/** Which leaders can hold each type of appointment. */
export const appointmentTypeLeaders = pgTable(
  'appointment_type_leaders',
  {
    wardId: wardId(),
    typeId: integer('type_id')
      .notNull()
      .references(() => appointmentTypes.id, { onDelete: 'cascade' }),
    leaderId: integer('leader_id')
      .notNull()
      .references(() => leaders.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.typeId, table.leaderId] }), index('appointment_type_leaders_ward').on(table.wardId)],
)

// Open times used to be added one by one. Nothing writes here any more. Drop it a release after leader_hours.
export const appointmentSlots = pgTable('appointment_slots', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  typeId: integer('type_id')
    .notNull()
    .references(() => appointmentTypes.id),
  leaderName: text('leader_name').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  booked: boolean('booked').notNull().default(false),
  // Became a leader's extra hours, or a secretary dealt with it by hand.
  moved: boolean('moved').notNull().default(false),
}, (table) => [uniqueIndex('appointment_slots_ward').on(table.wardId, table.id)])

// The database also refuses overlapping appointments for one leader: see appointments_no_overlap
// in the schedules migration, which Drizzle can't describe here.
export const appointments = pgTable(
  'appointments',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    // Only bookings made before leaders had hours.
    slotId: integer('slot_id')
      .unique()
      .references(() => appointmentSlots.id),
    // Empty when an old booking couldn't be matched to one leader, or the leader was deleted.
    leaderId: integer('leader_id').references(() => leaders.id, { onDelete: 'set null' }),
    leaderName: text('leader_name'),
    typeId: integer('type_id').references(() => appointmentTypes.id),
    // Empty only for old bookings whose slot was deleted before slots were protected.
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    status: text('status').$type<'booked' | 'cancelled'>().notNull().default('booked'),
    // Lets whoever booked move or cancel without an account.
    manageToken: text('manage_token').unique(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    notes: text('notes'),
    // The one member with this phone number, if there is one. Never shown to the public.
    memberId: integer('member_id').references((): AnyPgColumn => members.id, { onDelete: 'set null' }),
    // Whether to text about it, if whoever booked has signed up for texts. That's checked as each text goes.
    textsOk: boolean('texts_ok').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('appointments_ward').on(table.wardId, table.id),
    index('appointments_starts_at_idx').on(table.startsAt),
    // An empty end or start would block every other time for the leader.
    check(
      'appointments_leader_needs_time',
      sql`${table.leaderId} IS NULL OR (${table.startsAt} IS NOT NULL AND ${table.endsAt} IS NOT NULL AND ${table.startsAt} < ${table.endsAt})`,
    ),
  ],
)

export const sacramentPrograms = pgTable('sacrament_programs', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  date: calendarDate('date', { mode: 'string' }).notNull(),
  presiding: text('presiding'),
  conducting: text('conducting'),
  chorister: text('chorister'),
  organist: text('organist'),
  openingHymn: text('opening_hymn'),
  invocation: text('invocation'),
  sacramentHymn: text('sacrament_hymn'),
  speakers: text('speakers'),
  closingHymn: text('closing_hymn'),
  benediction: text('benediction'),
  announcements: text('announcements'),
  published: boolean('published').notNull().default(false),
}, (table) => [uniqueIndex('sacrament_programs_ward').on(table.wardId, table.id)])

export const members = pgTable('members', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  name: text('name').notNull(),
  phone: text('phone'),
  email: text('email'),
  birthday: text('birthday'),
  // Not used since callings moved to `leaders`. Drop it in a later release, once no live code reads it.
  calling: text('calling'),
  photoUrl: text('photo_url'),
  gender: text('gender').$type<Gender>(),
  organization: text('organization').$type<Organization>(),
  // `phone` as +18015550123, or empty if it can't be read. Set it with toMobile() whenever phone changes.
  mobile: text('mobile'),
  // From before people signed themselves up. Not used: see text_signups. Drop all three in a later deploy.
  textConsentAt: timestamp('text_consent_at', { withTimezone: true }),
  textConsentSource: text('text_consent_source').$type<'survey' | 'leader'>(),
  textConsentBy: integer('text_consent_by').references((): AnyPgColumn => portalUsers.id, { onDelete: 'set null' }),
}, (table) => [uniqueIndex('members_ward').on(table.wardId, table.id)])

/** Questions a ward added to its survey. Answers are saved with the question's words, not its id. See shared/survey.ts. */
export const surveyQuestions = pgTable('survey_questions', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  label: text('label').notNull(),
  hint: text('hint'),
  kind: text('kind').$type<AnswerKind>().notNull(),
  // Only for the kind "choice".
  choices: jsonb('choices').$type<string[]>().notNull().default([]),
  required: boolean('required').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
}, (table) => [uniqueIndex('survey_questions_ward').on(table.wardId, table.id)])

export const surveyResponses = pgTable('survey_responses', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  payload: jsonb('payload').$type<SurveyPayload>().notNull(),
  photoUrl: text('photo_url'),
  // Anyone can send a survey, so a leader has to add the person to the directory.
  status: text('status').$type<'pending' | 'added'>().notNull().default('pending'),
  memberId: integer('member_id').references(() => members.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('survey_responses_ward').on(table.wardId, table.id)])

export const prayerRequests = pgTable('prayer_requests', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('prayer_requests_ward').on(table.wardId, table.id)])

export const dateNights = pgTable('date_nights', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  host: text('host').notNull(),
  activity: text('activity').notNull(),
  guySpots: integer('guy_spots').notNull(),
  girlSpots: integer('girl_spots').notNull(),
  meetAt: text('meet_at').notNull(),
  pickup: text('pickup'),
  notes: text('notes'),
  manageToken: text('manage_token').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('date_nights_ward').on(table.wardId, table.id)])

export const dateNightSignups = pgTable('date_night_signups', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  dateNightId: integer('date_night_id')
    .notNull()
    .references(() => dateNights.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  gender: text('gender').notNull(),
}, (table) => [uniqueIndex('date_night_signups_ward').on(table.wardId, table.id)])

export const photos = pgTable('photos', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  url: text('url').notNull(),
  activity: text('activity'),
  submitter: text('submitter'),
  approved: boolean('approved').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('photos_ward').on(table.wardId, table.id)])

export const rides = pgTable('rides', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  destination: text('destination').notNull(),
  whenText: text('when_text').notNull(),
  seats: integer('seats'),
  notes: text('notes'),
  manageToken: text('manage_token').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('rides_ward').on(table.wardId, table.id)])

export const rideSignups = pgTable('ride_signups', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  rideId: integer('ride_id')
    .notNull()
    .references(() => rides.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
}, (table) => [uniqueIndex('ride_signups_ward').on(table.wardId, table.id)])

export const heGroups = pgTable('he_groups', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  name: text('name').notNull(),
  semester: text('semester').notNull(),
  leaders: text('leaders'),
}, (table) => [uniqueIndex('he_groups_ward').on(table.wardId, table.id)])

export const heGroupMembers = pgTable('he_group_members', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  groupId: integer('group_id')
    .notNull()
    .references(() => heGroups.id, { onDelete: 'cascade' }),
  apartment: text('apartment'),
  name: text('name').notNull(),
  isLeader: boolean('is_leader').notNull().default(false),
}, (table) => [uniqueIndex('he_group_members_ward').on(table.wardId, table.id)])

export const musicalSignups = pgTable('musical_signups', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  name: text('name').notNull(),
  piece: text('piece').notNull(),
  preferredDate: text('preferred_date'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('musical_signups_ward').on(table.wardId, table.id)])

export const rsvpEvents = pgTable('rsvp_events', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  title: text('title').notNull(),
  details: text('details'),
  open: boolean('open').notNull().default(true),
}, (table) => [uniqueIndex('rsvp_events_ward').on(table.wardId, table.id)])

export const rsvpResponses = pgTable('rsvp_responses', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  eventId: integer('event_id')
    .notNull()
    .references(() => rsvpEvents.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  attending: boolean('attending').notNull(),
  guests: integer('guests').notNull().default(0),
}, (table) => [uniqueIndex('rsvp_responses_ward').on(table.wardId, table.id)])

export const portalUsers = pgTable('portal_users', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: text('role').$type<Role>().notNull().default('activities'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  // The leader this person is, so their own appointments can go on their calendar.
  leaderId: integer('leader_id').references(() => leaders.id, { onDelete: 'set null' }),
  // Where to text them when someone replies (server/alerts.ts), and when they agreed. No date means alerts are off.
  alertMobile: text('alert_mobile'),
  alertsOkAt: timestamp('alerts_ok_at', { withTimezone: true }),
  // Gets the alerts that belong to nobody else in their group.
  alertBackup: boolean('alert_backup').notNull().default(false),
  // When their newest alert went, or will go if it's still to come.
  alertedAt: timestamp('alerted_at', { withTimezone: true }),
  /** Whether an alert is still to come, at `alertedAt`. */
  alertWaiting: boolean('alert_waiting').notNull().default(false),
  // When a leader last emailed them an invite.
  invitedAt: timestamp('invited_at', { withTimezone: true }),
  // When their calling ended. They can't sign in after that, unless the bishopric lets them back in.
  releasedAt: timestamp('released_at', { withTimezone: true }),
  // Tyler paused what they send then.
  textsPausedAt: timestamp('texts_paused_at', { withTimezone: true }),
  // From Twilio. Not used. Drop it in a later deploy.
  alertSid: text('alert_sid'),
}, (table) => [uniqueIndex('portal_users_ward').on(table.wardId, table.id)])

/** A leader's own Google Calendar. Their appointments go out to it, and the times they're busy come back. */
export const googleCalendars = pgTable('google_calendars', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => portalUsers.id, { onDelete: 'cascade' }),
  email: text('email'),
  // Google's tokens, encrypted. Empty for the stand-in used without Google's keys.
  sealedTokens: text('sealed_tokens'),
  // The calendar we made in their account. Empty until the first appointment is written.
  calendarId: text('calendar_id'),
  // What that calendar holds: appointment id to its times. Blank times mean we aren't sure.
  // Kept on this row, not in its own table, so one statement always changes it together with calendarId.
  written: jsonb('written').$type<Record<string, string>>().notNull().default({}),
  // One writer at a time, or an older time could land on top of a newer one.
  writingUntil: timestamp('writing_until', { withTimezone: true }),
  // Only starts and ends. We never learn what someone is doing.
  busy: jsonb('busy').$type<{ startsAt: string; endsAt: string }[]>().notNull().default([]),
  busyAskedAt: timestamp('busy_asked_at', { withTimezone: true }),
  busyReadAt: timestamp('busy_read_at', { withTimezone: true }),
  // Google says we're no longer allowed in. Only connecting again fixes it.
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
})

/** A private link that a calendar app subscribes to. Only a hash of its token is kept. */
export const calendarFeeds = pgTable('calendar_feeds', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => portalUsers.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastReadAt: timestamp('last_read_at', { withTimezone: true }),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => portalUsers.id, { onDelete: 'cascade' }),
  // Set only when the site's owner signed in with Google. The session then works in every ward.
  ownerEmail: text('owner_email'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

/** Emailed links for choosing a password (server/password-links.ts). Only a hash of each is kept. */
export const passwordLinks = pgTable('password_links', {
  tokenHash: text('token_hash').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => portalUsers.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

export const rateLimits = pgTable(
  'rate_limits',
  {
    // A hash of the action and the caller, never a raw IP address.
    key: text('key').primaryKey(),
    count: integer('count').notNull(),
    resetsAt: timestamp('resets_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('rate_limits_resets_at_idx').on(table.resetsAt)],
)

/**
 * Who replied STOP when we had one number. Copied to textStops, and not used. Drop it in a later deploy.
 */
export const oldTextOptOuts = pgTable(
  'text_opt_outs',
  {
    wardId: wardId(),
    mobile: text('mobile').notNull(),
    at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.wardId, table.mobile] })],
)

/** The numbers we text from, one for each group. Every ward shares them, unless it has one of its own. */
export const textNumbers = pgTable(
  'text_numbers',
  {
    id: serial('id').primaryKey(),
    group: text('group').$type<NumberGroup>().notNull(),
    // Empty for a number that every ward shares.
    wardId: integer('ward_id').references(() => wards.id),
    number: text('number').notNull().unique(),
  },
  (table) => [unique('text_numbers_one_each').on(table.group, table.wardId).nullsNotDistinct()],
)

/**
 * Who replied STOP to one of our numbers, or START after it. It has no ward on purpose: wards share the numbers,
 * and STOP is to the number. Kept after START too, so an old STOP that arrives late doesn't count.
 */
export const textStops = pgTable(
  'text_stops',
  {
    group: text('group').$type<NumberGroup>().notNull(),
    mobile: text('mobile').notNull(),
    stopped: boolean('stopped').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.group, table.mobile] })],
)

/**
 * People who agreed to texts from a ward, by phone. Someone can agree in more than one ward. Only they can add
 * themselves, with a code sent to that phone, and a reply goes to the ward they chose here.
 */
export const textSignups = pgTable(
  'text_signups',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    mobile: text('mobile').notNull(),
    agreedAt: timestamp('agreed_at', { withTimezone: true }).notNull(),
    // When they left this ward's texts, like after moving. Agreeing again empties it.
    leftAt: timestamp('left_at', { withTimezone: true }),
    // What they turned off on the texts page. STOP is in text_stops.
    offGroups: text('off_groups').array().$type<NumberGroup[]>().notNull().default(sql`'{}'::text[]`),
    offCategories: text('off_categories').array().$type<TextCategory[]>().notNull().default(sql`'{}'::text[]`),
  },
  (table) => [
    uniqueIndex('text_signups_ward_mobile').on(table.wardId, table.mobile),
    index('text_signups_mobile_idx').on(table.mobile),
  ],
)

/** The record of each time someone agreed, exactly as they saw it. Rows are only added. */
export const textConsents = pgTable(
  'text_consents',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    mobile: text('mobile').notNull(),
    source: text('source').$type<'texts_page'>().notNull(),
    wording: text('wording').notNull(),
    adult: boolean('adult').notNull(),
    // What was on and off when they agreed.
    choices: jsonb('choices').$type<{ offGroups: NumberGroup[]; offCategories: TextCategory[]; moved: boolean }>().notNull(),
    at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('text_consents_mobile_idx').on(table.mobile)],
)

/**
 * The code someone asked us to text them. These three tables have no ward on purpose: a phone belongs to a person,
 * who may be in more than one ward, and the numbers they text are shared.
 */
export const phoneCodes = pgTable('phone_codes', {
  mobile: text('mobile').primaryKey(),
  // A keyed hash, because six digits are easy to guess from a plain one.
  codeHash: text('code_hash').notNull(),
  tries: integer('tries').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

/** A browser that entered the code for a phone. Only a hash of what's in its cookie is kept. */
export const phoneSessions = pgTable('phone_sessions', {
  idHash: text('id_hash').primaryKey(),
  mobile: text('mobile').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

/** Someone in more than one ward texted a number, so we asked which one it's for. */
export const textQuestions = pgTable(
  'text_questions',
  {
    group: text('group').$type<NumberGroup>().notNull(),
    mobile: text('mobile').notNull(),
    // In the order we listed them.
    wardIds: integer('ward_ids').array().notNull(),
    chosen: integer('chosen'),
    // Bird's id for the text that chose it, so one that arrives twice isn't taken for a message.
    answerId: text('answer_id'),
    at: timestamp('at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.group, table.mobile] })],
)

/** What they texted, kept until they say which ward it's for. The daily job deletes it after a day. */
export const textHeld = pgTable('text_held', {
  providerId: text('provider_id').primaryKey(),
  group: text('group').$type<NumberGroup>().notNull(),
  mobile: text('mobile').notNull(),
  body: text('body').notNull(),
  pictures: integer('pictures').notNull().default(0),
  media: jsonb('media').$type<{ id: string; type: string }[]>().notNull(),
  at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
})

/** One conversation with one phone number. */
export const textThreads = pgTable(
  'text_threads',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    mobile: text('mobile').notNull(),
    // Which of our numbers they text here, which also says who can read it.
    numberGroup: text('number_group').$type<NumberGroup>().notNull().default('executive_secretary'),
    // Empty for a number we don't know, or one that several members share. Deleting the member deletes their texts.
    memberId: integer('member_id').references(() => members.id, { onDelete: 'cascade' }),
    // Which leader is looking after it.
    assignedTo: integer('assigned_to').references(() => portalUsers.id, { onDelete: 'set null' }),
    // The newest text when a leader marked it done. A later one from them opens it again.
    doneMessageId: integer('done_message_id'),
  },
  (table) => [
    uniqueIndex('text_threads_ward').on(table.wardId, table.id),
    uniqueIndex('text_threads_ward_group_mobile').on(table.wardId, table.numberGroup, table.mobile),
    index('text_threads_member_id_idx').on(table.memberId)],
)

/** The template a message started from, and whether a leader changed it. Empty for one written from scratch. */
const startedFrom = {
  template: text('template').$type<TemplateKey>(),
  templateVersion: integer('template_version'),
  edited: boolean('edited'),
}

export const textMessages = pgTable(
  'text_messages',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    threadId: integer('thread_id')
      .notNull()
      .references(() => textThreads.id, { onDelete: 'cascade' }),
    // An event is a line about an appointment, like "Booked with Lee". It isn't a text.
    direction: text('direction').$type<'in' | 'out' | 'event'>().notNull(),
    body: text('body').notNull(),
    // How many pictures and videos came with it. Bird keeps the files for 30 days, and server/bird.ts gets them when a leader looks.
    pictures: integer('pictures').notNull().default(0),
    // Bird's id and type for each one it kept.
    media: jsonb('media').$type<{ id: string; type: string }[]>(),
    kind: text('kind').$type<'person' | 'list' | 'automatic'>().notNull(),
    // What it's about, which people can turn off. Empty for one everyone gets, like the text after they sign up.
    category: text('category').$type<TextCategory>(),
    ...startedFrom,
    // Which reminder this is.
    reminder: text('reminder').$type<'day' | 'hour'>(),
    authorId: integer('author_id').references(() => portalUsers.id, { onDelete: 'set null' }),
    // The presidency that can see this one. Empty means only the bishopric and secretaries.
    // A reply takes it from the last text we sent them. It's saved here, so a new role or leader never reveals old texts.
    organization: text('organization').$type<Organization>(),
    appointmentId: integer('appointment_id').references(() => appointments.id, { onDelete: 'set null' }),
    // Who on a list this is for. Unique, so nobody can be texted twice for one list, whatever goes wrong.
    recipientId: integer('recipient_id')
      .unique()
      .references((): AnyPgColumn => outreachRecipients.id, { onDelete: 'set null' }),
    // Which of our four numbers it went from or came to. Empty for texts from before there were four.
    numberGroup: text('number_group').$type<NumberGroup>(),
    // Bird's id.
    providerId: text('provider_id').unique(),
    // From Twilio. Not used. Drop both in a later deploy.
    twilioSid: text('twilio_sid').unique(),
    status: text('status').$type<TextStatus>().notNull(),
    oldErrorCode: integer('error_code'),
    // Why it failed: a word from Bird. See whyNotSent().
    error: text('error'),
    // Only for a text that waits. server/texting.ts sends it then.
    sendAt: timestamp('send_at', { withTimezone: true }),
    // When it was handed to Bird, and how many times Bird said to try later.
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    tries: integer('tries').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('text_messages_ward').on(table.wardId, table.id),
    index('text_messages_thread_id_idx').on(table.threadId, table.id),
    index('text_messages_created_at_idx').on(table.createdAt),
    index('text_messages_waiting').on(table.sendAt).where(sql`${table.status} = 'waiting'`),
    // One live reminder of each kind for a time, however many times we try to schedule it.
    uniqueIndex('text_messages_one_reminder')
      .on(table.appointmentId, table.reminder, table.sendAt)
      .where(sql`${table.reminder} IS NOT NULL AND ${table.status} NOT IN ('cancelling', 'cancelled', 'failed')`),
  ],
)

/** A list that goes out again every few months, until someone stops it by deleting this. server/repeats.ts sends it. */
export const outreachRepeats = pgTable('outreach_repeats', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  body: text('body').notNull(),
  typeId: integer('type_id').references(() => appointmentTypes.id),
  // As on the list itself.
  page: text('page'),
  category: text('category').$type<TextCategory>(),
  ...startedFrom,
  audience: text('audience').notNull(),
  // Who gets it is worked out each time, so new members are included.
  rule: jsonb('rule').$type<RepeatRule>().notNull(),
  months: integer('months').notNull(),
  // 1 to 4, or 5 for the last: which one of startsOn's weekday in the month. Empty is the same day of the month.
  week: integer('week'),
  // Later dates are counted from here: the day it was first sent, or the next date a leader chose. That way the 31st stays the 31st where a month has one.
  startsOn: calendarDate('starts_on').notNull(),
  nextOn: calendarDate('next_on').notNull(),
  createdBy: integer('created_by').references(() => portalUsers.id, { onDelete: 'set null' }),
  // As on the list itself.
  organization: text('organization').$type<Organization>(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('outreach_repeats_ward').on(table.wardId, table.id)])

/** One message to a list of members. */
export const outreach = pgTable('outreach', {
  id: serial('id').primaryKey(),
  wardId: wardId(),
  // Made by the page that sends it, so pressing Send twice makes one list.
  requestKey: text('request_key').notNull().unique(),
  body: text('body').notNull(),
  // What the booking link is for. Empty for a message without one.
  typeId: integer('type_id').references(() => appointmentTypes.id),
  // The ward page its link opens, like "/calendar?event=3", if it isn't a booking link.
  page: text('page'),
  // Empty for lists from before leaders chose one. See senderOf().
  category: text('category').$type<TextCategory>(),
  ...startedFrom,
  // A leader turned its booking links off.
  linksOff: boolean('links_off').notNull().default(false),
  // Who it was for, in words, like "Elders Quorum".
  audience: text('audience').notNull(),
  createdBy: integer('created_by').references(() => portalUsers.id, { onDelete: 'set null' }),
  // The presidency whose list this is. Empty for the bishopric's.
  organization: text('organization').$type<Organization>(),
  // Only on a list that went out by itself. Stopping the repeat empties it, so nobody else on the list is texted.
  repeatId: integer('repeat_id').references(() => outreachRepeats.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [uniqueIndex('outreach_ward').on(table.wardId, table.id)])

/** Everyone a list was for, fixed when it was sent. */
export const outreachRecipients = pgTable(
  'outreach_recipients',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    outreachId: integer('outreach_id')
      .notNull()
      .references(() => outreach.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    // The secret in their booking link.
    token: text('token').notNull().unique(),
    // Where we are with them. Whether the text arrived is on the text itself.
    status: text('status').$type<'queued' | 'sending' | 'done' | 'skipped'>().notNull().default('queued'),
    skipReason: text('skip_reason').$type<SkipReason>(),
    // When a batch took them. If it died before saving a text, a later batch takes them again.
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('outreach_recipients_ward').on(table.wardId, table.id),
    uniqueIndex('outreach_recipients_once').on(table.outreachId, table.memberId),
    index('outreach_recipients_member_id_idx').on(table.memberId),
  ],
)

/** What Tyler paused for every ward: everything, or one of the four numbers. A ward or a leader has it on their own row. */
export const textPauses = pgTable('text_pauses', {
  what: text('what').$type<'everything' | NumberGroup>().primaryKey(),
  at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
})

/** Someone told us about a text they shouldn't have gotten. Only the site's owner reads these, never the ward. */
export const textReports = pgTable(
  'text_reports',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    mobile: text('mobile').notNull(),
    // Empty if they didn't say which, or it has been deleted since.
    messageId: integer('message_id').references(() => textMessages.id, { onDelete: 'set null' }),
    reason: text('reason').$type<ReportReason>().notNull(),
    note: text('note'),
    at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
    // When Tyler was finished with it.
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (table) => [index('text_reports_at_idx').on(table.at)],
)

/** Short addresses for texts, like /s/3fK9xQ2mLp7. Each opens one ward page until it expires. Deleting one turns it off. */
export const shortLinks = pgTable(
  'short_links',
  {
    token: text('token').primaryKey(),
    wardId: wardId(),
    // Inside the ward, like "/calendar?event=3". It can hold a private link's secret, so never log it.
    path: text('path').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [uniqueIndex('short_links_ward_path').on(table.wardId, table.path), index('short_links_expires_at_idx').on(table.expiresAt)],
)

/** How far each leader has read. Everyone has their own, so one secretary reading a text doesn't hide it from another. */
export const textReads = pgTable(
  'text_reads',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => portalUsers.id, { onDelete: 'cascade' }),
    threadId: integer('thread_id')
      .notNull()
      .references(() => textThreads.id, { onDelete: 'cascade' }),
    // The newest message they had seen. Not a time, so a text that arrives as they read still counts as new.
    lastMessageId: integer('last_message_id').notNull(),
    // The newest message we alerted them about. Past last_message_id, they haven't opened it, so they aren't told again.
    alertedMessageId: integer('alerted_message_id'),
  },
  (table) => [primaryKey({ columns: [table.userId, table.threadId] })],
)

/** Which leader opened or wrote in a conversation, and when. Goes with the conversation. */
export const textLog = pgTable(
  'text_log',
  {
    id: serial('id').primaryKey(),
    wardId: wardId(),
    threadId: integer('thread_id')
      .notNull()
      .references(() => textThreads.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => portalUsers.id, { onDelete: 'set null' }),
    // Their name then, for after their account is removed.
    userName: text('user_name').notNull(),
    action: text('action').$type<'viewed' | 'sent'>().notNull(),
    at: timestamp('at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('text_log_thread_id_idx').on(table.threadId, table.at)],
)
