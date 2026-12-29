import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { sql } from 'drizzle-orm'
import { db } from './db.ts'
import { databaseUrl, isLocalDatabase } from './database-url.ts'
import { winter2027Events } from './calendar-seed.ts'
import * as schema from './schema.ts'
import {
  announcements,
  appointmentTypeLeaders,
  appointmentTypes,
  events,
  leaderDateChanges,
  leaders,
  portalUsers,
  settings,
  wards,
} from './schema.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { usualTypes } from './new-ward.ts'

const welcomeLetter = `Welcome to the Provo YSA 172nd Ward.

We meet Sundays at 10:20 AM for sacrament meeting and 11:20 AM for second hour in the Maeser Building, 2nd Floor, on the BYU Campus.

Please complete the ward survey so we can get to know you, and check the calendar for institute, ward prayer, and activities this semester.

Whether you are a member of The Church of Jesus Christ of Latter-day Saints or just visiting, you are welcome here.`

const DEFAULT_PASSWORD = 'changeme'

function portalPassword() {
  const password = process.env.PORTAL_ADMIN_PASSWORD || DEFAULT_PASSWORD
  if (!isLocalDatabase(databaseUrl()) && (password === DEFAULT_PASSWORD || password.length < 12)) {
    throw new Error(
      'Set PORTAL_ADMIN_PASSWORD to a password of at least 12 characters before seeding a hosted database.',
    )
  }
  return password
}

async function hasData() {
  for (const table of Object.values(schema)) {
    const rows = await db.select({ found: sql`1` }).from(table).limit(1)
    if (rows.length > 0) return true
  }
  return false
}

async function reset() {
  await db.execute(sql`
    TRUNCATE TABLE
      rate_limits, sessions, portal_users, rsvp_responses, rsvp_events, musical_signups,
      he_group_members, he_groups, ride_signups, rides, photos, date_night_signups,
      date_nights, prayer_requests, survey_responses, members, sacrament_programs,
      appointments, appointment_slots, appointment_type_leaders, appointment_types,
      leader_hours, leader_date_changes, events, announcements,
      leaders, settings, ward_old_slugs, wards,
      calendar_feeds, google_calendars, outreach_recipients, outreach, outreach_repeats, short_links,
      text_reads, text_log, text_messages, text_threads, text_opt_outs, text_stops, text_numbers,
      text_signups, text_consents, phone_codes, phone_sessions, text_questions, text_held
    RESTART IDENTITY CASCADE
  `)
}

async function seed() {
  const password = portalPassword()
  if (process.argv.includes('--reset')) {
    if (!isLocalDatabase(databaseUrl())) {
      throw new Error('Refusing to erase a hosted database. Reset the branch in Neon instead.')
    }
    await reset()
  } else if (await hasData()) {
    throw new Error(
      'This database already has data, so nothing was changed. To erase everything and start over, run: npm run db:seed -- --reset',
    )
  }

  await db.insert(wards).values({ slug: FIRST_WARD, texting: true, smsName: 'Provo YSA 172nd', listed: true })
  await db.insert(settings).values({
    id: 1,
    wardName: 'Provo YSA 172nd Ward',
    shortName: '172nd Ward',
    city: 'Provo, Utah',
    temple: 'Provo City Center Temple',
    stakeName: 'Provo Utah YSA 12th Stake',
    tagline: 'A home away from home at BYU',
    sacramentTime: '10:20 AM',
    secondHourTime: '11:20 AM',
    address: 'Maeser Building, 2nd Floor, BYU Campus, Provo, UT 84602',
    mapsQuery: 'Maeser Building BYU Provo UT',
    groupmeUrl: null,
    welcomeLetter,
    semester: 'Winter 2027',
  })

  // Made-up people. Never put a real leader's details here.
  const leaderRows = [
    { name: 'Adam Example', calling: 'Bishop', phone: '801-555-0101', email: 'adam@example.com', sortOrder: 1, featured: true },
    { name: 'Ben Sample', calling: '1st Counselor', phone: '801-555-0102', email: 'ben@example.com', sortOrder: 2, featured: true },
    { name: 'Carl Placeholder', calling: '2nd Counselor', phone: '801-555-0103', email: 'carl@example.com', sortOrder: 3, featured: true },
    { name: 'Dan Example', calling: 'Ward Executive Secretary', phone: '801-555-0104', email: 'dan@example.com', sortOrder: 4, featured: true },
    { name: 'Evan Sample', calling: 'Asst Exec Sec (2nd Counselor)', phone: '801-555-0105', email: 'evan@example.com', sortOrder: 5, featured: false },
    { name: 'TBD', calling: 'Asst Exec Sec', phone: null, email: null, sortOrder: 6, featured: false },
    { name: 'Frank Placeholder', calling: 'Ward Clerk', phone: '801-555-0107', email: 'frank@example.com', sortOrder: 7, featured: true },
    { name: 'TBD', calling: 'Asst Clerk', phone: null, email: null, sortOrder: 8, featured: false },
    { name: 'George Example', calling: 'Asst Clerk—Membership', phone: '801-555-0109', email: 'george@example.com', sortOrder: 9, featured: false },
    { name: 'Henry Sample', calling: 'Asst Clerk—Finance', phone: '801-555-0110', email: 'henry@example.com', sortOrder: 10, featured: false },
    { name: 'Ian Placeholder', calling: 'Asst Ward Secretary (1st Counselor)', phone: '801-555-0111', email: 'ian@example.com', sortOrder: 11, featured: false },
  ]
  // Only the leaders on the home page have a public phone and email to start with.
  const taking = ['Bishop', '1st Counselor', '2nd Counselor']
  const savedLeaders = await db
    .insert(leaders)
    .values(
      leaderRows.map((leader) => ({ wardId: 1,
        ...leader,
        area: 'bishopric' as const,
        listed: true,
        contactPublic: leader.featured,
        takesAppointments: taking.includes(leader.calling),
      })),
    )
    .returning()

  await db.insert(announcements).values([
    { wardId: 1, body: 'Welcome to Winter semester 2027. Check the calendar for institute, ward prayer, and activities.', isNew: true, sortOrder: 1 },
    { wardId: 1, body: 'Please complete the ward survey so the bishopric can get to know you.', isNew: true, sortOrder: 2 },
    { wardId: 1, body: 'Sacrament meeting is at 10:20 AM in the Maeser Building, 2nd Floor.', isNew: false, sortOrder: 3 },
  ])

  await db.insert(events).values(winter2027Events.map((event) => ({ ...event, wardId: 1 })))

  const types = await db
    .insert(appointmentTypes)
    .values(usualTypes.map((type) => ({ ...type, wardId: 1 })))
    .returning()

  const holders: Record<string, string[]> = {
    bishop: ['Bishop'],
    tr_renewal: taking,
    living_ordinance: ['Bishop'],
    endorsement: taking,
    tithing: ['Bishop'],
    other_leader: ['1st Counselor', '2nd Counselor'],
  }
  await db.insert(appointmentTypeLeaders).values(
    types.flatMap((type) =>
      savedLeaders
        .filter((leader) => holders[type.slug]?.includes(leader.calling))
        .map((leader) => ({ wardId: 1, typeId: type.id, leaderId: leader.id })),
    ),
  )

  const bishop = savedLeaders.find((leader) => leader.calling === 'Bishop')
  if (bishop) {
    await db.insert(leaderDateChanges).values(
      ['2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31'].map((date) => ({ wardId: 1,
        leaderId: bishop.id,
        date,
        kind: 'extra' as const,
        starts: '16:00',
        ends: '17:00',
      })),
    )
  }

  const passwordHash = await bcrypt.hash(password, 10)
  const admins = [
    {
      email: (process.env.PORTAL_ADMIN_EMAIL ?? 'bishop@example.com').toLowerCase(),
      name: 'Ward Admin',
    },
    {
      email: (process.env.PORTAL_ADMIN_EMAIL_2 ?? 'clerk@example.com').toLowerCase(),
      name: '172nd Ward Admin',
    },
  ].filter((admin, index, all) => admin.email && all.findIndex((other) => other.email === admin.email) === index)

  await db.insert(portalUsers).values(
    admins.map((admin) => ({ wardId: 1,
      email: admin.email,
      passwordHash,
      name: admin.name,
      role: 'bishopric' as const,
      // Both accounts start with one shared password, so a hosted site makes each person replace it.
      mustChangePassword: !isLocalDatabase(databaseUrl()),
    })),
  )

  console.log(`Seeded ${winter2027Events.length} calendar events`)
  console.log(`Portal logins: ${admins.map((admin) => admin.email).join(', ')}`)
}

seed()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  })
