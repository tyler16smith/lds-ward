import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { expect, it, vi } from 'vitest'
import { toMobile } from '../shared/texting.ts'

const query = async (db: PGlite, text: string) =>
  (await db.query<Record<string, unknown>>(text, [], { rowMode: 'array' } as never)).rows
const run = (db: PGlite, name: string) => db.exec(readFileSync(`drizzle/${name}.sql`, 'utf8'))

// Each starts its own Postgres, which is slow on a busy computer.
vi.setConfig({ testTimeout: 30_000 })

// The foundation migration changes live data, so prove it on a database made before it.
it('upgrades an old database without losing anything', async () => {
  const db = new PGlite()
  await run(db, '0000_baseline')
  await db.exec(`
    INSERT INTO events (date, start_time, title, location) VALUES
      ('2027-01-04', '7:00 PM', 'A', 'Example Apartments Apt 1'), ('2027-01-05', '7pm', 'B', 'Maeser Building'),
      ('2027-01-06', 'TBD', 'C', NULL), ('2027-01-07', 'After church', 'D', 'Homes'),
      ('2027-04-04', '10:00 AM', 'General Conference (Saturday)', NULL);
    INSERT INTO leaders (name, calling, featured) VALUES ('Shown', 'Bishop', true), ('Not shown', 'Clerk', false);
    INSERT INTO portal_users (email, password_hash, name) VALUES ('a@x', 'same', 'A'), ('b@x', 'same', 'B'), ('c@x', 'own', 'C');
    INSERT INTO members (name) VALUES ('Taylor');
    INSERT INTO survey_responses (payload) VALUES ('{"fullName":"Taylor"}');
    INSERT INTO appointment_types (slug, name) VALUES ('bishop', 'Bishop');
    INSERT INTO appointment_slots (type_id, leader_name, starts_at, ends_at, booked) VALUES (1, 'B', now(), now(), true);
    INSERT INTO appointments (slot_id, name, phone) VALUES (1, 'Kept', '1'), (99, 'Slot deleted', '2'), (1, 'Duplicate', '3');
    INSERT INTO ride_signups (ride_id, name) VALUES (42, 'Orphan');
  `)
  await run(db, '0001_foundation')

  const rows = (text: string) => query(db, text)
  expect(await rows('SELECT title, date::text, start_time::text, location_private, description FROM events ORDER BY id')).toEqual([
    ['A', '2027-01-04', '19:00:00', true, null],
    ['B', '2027-01-05', '19:00:00', false, null],
    ['C', '2027-01-06', null, false, null],
    ['D', '2027-01-07', null, true, 'Time: After church'],
    ['General Conference (Saturday)', '2027-04-03', '10:00:00', false, null],
  ])
  expect(await rows('SELECT contact_public FROM leaders ORDER BY id')).toEqual([[true], [false]])
  expect(await rows('SELECT role, must_change_password FROM portal_users ORDER BY id')).toEqual([
    ['bishopric', true],
    ['bishopric', true],
    ['bishopric', false],
  ])
  expect(await rows('SELECT status, member_id FROM survey_responses')).toEqual([['added', 1]])
  expect(await rows('SELECT name, slot_id FROM appointments ORDER BY id')).toEqual([
    ['Kept', 1],
    ['Slot deleted', null],
    ['Duplicate', null],
  ])
  expect(await rows('SELECT count(*)::int FROM ride_signups')).toEqual([[0]])
})

// Open times used to be typed in one by one, with the leader's name as text.
it('moves old bookings and open times to leaders’ schedules', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  await run(db, '0000_baseline')
  await run(db, '0001_foundation')
  await db.exec(`
    INSERT INTO leaders (name, calling) VALUES
      ('Pat Lee', 'Bishop'), ('Kim Ray', '1st Counselor'), ('Al Fox', 'Clerk'), ('Al Fox', 'Asst Clerk'),
      ('TBD', '2nd Counselor'), ('Jo Poe', 'Asst Exec Sec (2nd Counselor)');
    INSERT INTO appointment_types (slug, name) VALUES ('bishop', 'Bishop'), ('tithing', 'Tithing'), ('other_leader', 'Other');
    INSERT INTO appointment_slots (type_id, leader_name, starts_at, ends_at, booked) VALUES
      (1, 'Bishop Lee', '2090-01-08 13:00-07', '2090-01-08 13:30-07', true),
      (1, 'pat lee', '2090-01-08 13:15-07', '2090-01-08 13:45-07', true),
      (3, 'Kim Ray', '2090-01-08 13:15-07', '2090-01-08 13:45-07', true),
      (3, 'Al Fox', '2090-01-08 13:00-07', '2090-01-08 13:30-07', true),
      (1, 'Bishop Lee', '2090-01-08 14:00-07', '2090-01-08 14:00-07', true),
      (1, 'Bishop Lee', '2090-07-09 16:00-06', '2090-07-09 16:30-06', false),
      (2, 'Bishop Lee', '2090-07-09 16:00-06', '2090-07-09 16:30-06', false),
      (3, 'Someone Else', '2090-07-09 16:00-06', '2090-07-09 16:30-06', false),
      (1, 'Bishop Lee', '2020-01-05 13:00-07', '2020-01-05 13:30-07', false);
    INSERT INTO appointments (slot_id, name, phone, notes) VALUES
      (1, 'First', '1', 'Kept note'), (2, 'Overlaps', '2', NULL), (3, 'Other leader', '3', NULL),
      (4, 'Two leaders fit', '4', NULL), (5, 'No length', '5', NULL), (NULL, 'No slot', '6', NULL);
  `)
  await run(db, '0002_schedules')

  expect(await query(db, 'SELECT name, leader_id, leader_name, type_id, status, notes, starts_at IS NOT NULL FROM appointments ORDER BY id')).toEqual([
    ['First', 1, 'Bishop Lee', 1, 'booked', 'Kept note', true],
    ['Overlaps', null, 'pat lee', 1, 'booked', null, true],
    ['Other leader', 2, 'Kim Ray', 3, 'booked', null, true],
    ['Two leaders fit', null, 'Al Fox', 3, 'booked', null, true],
    ['No length', null, 'Bishop Lee', 1, 'booked', null, true],
    ['No slot', null, null, null, 'booked', null, false],
  ])
  expect(await query(db, 'SELECT leader_id, date::text, kind, starts::text, ends::text FROM leader_date_changes')).toEqual([
    [1, '2090-07-09', 'extra', '16:00:00', '16:30:00'],
  ])
  expect(await query(db, 'SELECT leader_name FROM appointment_slots WHERE NOT booked AND NOT moved AND starts_at > now()')).toEqual([
    ['Someone Else'],
  ])
  expect(await query(db, 'SELECT id FROM leaders WHERE takes_appointments ORDER BY id')).toEqual([[1], [2]])
  expect(await query(db, 'SELECT slug, minutes, listed FROM appointment_types ORDER BY id')).toEqual([
    ['bishop', 30, true],
    ['tithing', 15, true],
    ['other_leader', 30, true],
    ['ministering', 15, false],
  ])
})

it('leaves a new database empty, so it can still be seeded', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  for (const name of ['0000_baseline', '0001_foundation', '0002_schedules', '0003_member_texting', '0004_texts']) await run(db, name)
  expect(await query(db, 'SELECT count(*)::int FROM appointment_types')).toEqual([[0]])
})

it('reads existing phone numbers like the site does, and assumes nobody agreed to texts', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  for (const name of ['0000_baseline', '0001_foundation', '0002_schedules']) await run(db, name)
  const phones = ['801-555-0123', '(801) 555 0124', '+18015550125', '1.801.555.0126', '555-0123', '801-555-0123 x4', '011-555-0123', '', null]
  for (const phone of phones) await db.query('INSERT INTO members (name, phone) VALUES ($1, $2)', ['Sam', phone])
  await run(db, '0003_member_texting')
  expect(await query(db, 'SELECT mobile, text_consent_at FROM members ORDER BY id')).toEqual(phones.map((phone) => [toMobile(phone), null]))
})

it('doesn’t assume people who booked before texting agreed to it', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  for (const name of ['0000_baseline', '0001_foundation', '0002_schedules', '0003_member_texting']) await run(db, name)
  await db.exec(`INSERT INTO appointments (name, phone) VALUES ('Sam', '801-555-0123')`)
  await run(db, '0004_texts')
  expect(await query(db, 'SELECT name, texts_ok, member_id FROM appointments')).toEqual([['Sam', false, null]])
})

it('matches portal accounts to leaders only when it’s sure', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  for (const name of ['0000_baseline', '0001_foundation', '0002_schedules', '0003_member_texting', '0004_texts', '0005_outreach']) {
    await run(db, name)
  }
  await db.exec(`
    INSERT INTO leaders (name, calling, email) VALUES
      ('Pat Lee', 'Bishop', NULL), ('Kim Ray', '1st Counselor', 'Kim@x.org'), ('Al Fox', 'Clerk', NULL), ('Al Fox', 'Asst Clerk', NULL);
    INSERT INTO portal_users (email, password_hash, name) VALUES
      ('pat@x.org', 'h', 'pat lee '), ('kim@x.org', 'h', 'Counselor'), ('al@x.org', 'h', 'Al Fox'), ('admin@x.org', 'h', 'Ward Admin');
  `)
  await run(db, '0006_calendars')
  expect(await query(db, 'SELECT leader_id FROM portal_users ORDER BY id')).toEqual([[1], [2], [null], [null]])
})

// Several wards share the site now. Everything from before belongs to the first one.
it('gives the first ward everything there was', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  const before = readdirSync('drizzle').filter((file) => /^000[0-8]_.*\.sql$/.test(file)).sort()
  for (const file of before) await run(db, file.replace('.sql', ''))
  await db.exec(`
    INSERT INTO settings (ward_name, stake_name, tagline, sacrament_time, second_hour_time, address, maps_query, welcome_letter)
      VALUES ('Provo YSA 172nd Ward', 'Stake', 'Hi', '10:20 AM', '11:20 AM', 'Here', 'Here', 'Welcome');
    INSERT INTO leaders (name, calling) VALUES ('Lee', 'Bishop');
    INSERT INTO members (name, mobile) VALUES ('Sam', '+18015550100');
    INSERT INTO appointment_types (slug, name) VALUES ('bishop', 'Bishop');
    INSERT INTO appointments (type_id, leader_id, member_id, name, phone, starts_at, ends_at)
      VALUES (1, 1, 1, 'Sam', '1', now(), now() + interval '30 minutes');
    INSERT INTO text_opt_outs (mobile) VALUES ('+18015550100');
    INSERT INTO text_threads (mobile, member_id) VALUES ('+18015550100', 1);
  `)
  await run(db, '0009_wards')
  const rows = (text: string) => query(db, text)
  expect(await rows('SELECT id, slug, texting FROM wards')).toEqual([[1, 'provo-ysa-172', true]])
  expect(await rows('SELECT id, ward_name, short_name, city FROM settings')).toEqual([[1, 'Provo YSA 172nd Ward', '172nd Ward', 'Provo, Utah']])

  // The code that was live before the deploy says nothing about wards, and keeps working in between.
  await db.exec(`
    INSERT INTO members (name) VALUES ('Ann');
    INSERT INTO text_threads (mobile) VALUES ('+18015550100') ON CONFLICT (mobile) DO NOTHING;
    INSERT INTO appointment_types (slug, name) VALUES ('bishop', 'Again') ON CONFLICT (slug) DO NOTHING;
    INSERT INTO text_opt_outs (mobile) VALUES ('+18015550100') ON CONFLICT DO NOTHING;
  `)
  for (const table of ['leaders', 'appointments', 'text_opt_outs', 'text_threads', 'appointment_types']) {
    expect(await rows(`SELECT ward_id FROM ${table}`), table).toEqual([[1]])
  }
  expect(await rows('SELECT ward_id FROM members')).toEqual([[1], [1]])

  // After the second step, forgetting the ward is an error, and two wards can share a type's name and a number.
  await run(db, '0010_wards_required')
  await expect(db.exec(`INSERT INTO members (name) VALUES ('Nobody')`)).rejects.toThrow('ward_id')
  await db.exec(`
    INSERT INTO wards (slug) VALUES ('provo-ysa-180');
    INSERT INTO appointment_types (ward_id, slug, name) VALUES (2, 'bishop', 'Bishop');
    INSERT INTO text_threads (ward_id, mobile) VALUES (2, '+18015550100');
  `)
  // Only the ward that was here is on the front page.
  await run(db, '0011_listed_wards')
  expect(await rows('SELECT id, listed FROM wards ORDER BY id')).toEqual([[1, true], [2, false]])
})

it('keeps leaders public when callings arrive, and links only people it’s sure about', async () => {
  const db = new PGlite({ extensions: { btree_gist } })
  const names = readdirSync('drizzle').filter((name) => name.endsWith('.sql')).map((name) => name.replace('.sql', '')).sort()
  for (const name of names.slice(0, names.indexOf('0012_callings'))) await run(db, name)
  await db.exec(`
    INSERT INTO wards (slug) VALUES ('a-one'), ('a-two');
    INSERT INTO members (ward_id, name, phone, email, calling) VALUES
      (1, 'Al Fox', '(801) 555-0101', NULL, 'ward clerk'),
      (1, 'Sam Lee', '801-555-0102', NULL, 'Teacher'),
      (1, 'Kim Ray', NULL, 'KIM@example.com', NULL),
      (1, 'Jo Poe', '1', NULL, ' '),
      (1, 'Jo Poe', '2', NULL, NULL),
      (1, 'Ed Orr', NULL, NULL, 'Sunday School Teacher'),
      (2, 'Pat Day', '801-555-0109', NULL, NULL);
    INSERT INTO leaders (ward_id, name, calling, phone, email, organization, sort_order) VALUES
      (1, 'al fox', 'Ward Clerk', '+1 801 555 0101', NULL, NULL, 1),
      (1, 'Sam Lee', 'Bishop', '801-555-9999', NULL, NULL, 2),
      (1, 'Kim Ray', 'President', NULL, 'kim@example.com', 'relief_society', 3),
      (1, 'Jo Poe', 'Greeter', NULL, NULL, NULL, 4),
      (1, 'Pat Day', 'Organist', '801-555-0109', NULL, NULL, 5),
      (1, 'TBD', 'Asst Exec Sec', NULL, NULL, NULL, 6);
  `)
  await run(db, '0012_callings')
  expect(await query(db, 'SELECT ward_id, name, calling, member_id, area, listed, sort_order FROM leaders ORDER BY id')).toEqual([
    [1, 'Al Fox', 'Ward Clerk', 1, 'bishopric', true, 1],
    // The bishop only shares a name with a member.
    [1, 'Sam Lee', 'Bishop', null, 'bishopric', true, 2],
    [1, 'Kim Ray', 'President', 3, 'relief_society', true, 3],
    [1, 'Jo Poe', 'Greeter', null, 'other', true, 4],
    // Someone in another ward.
    [1, 'Pat Day', 'Organist', null, 'other', true, 5],
    [1, 'TBD', 'Asst Exec Sec', null, 'bishopric', true, 6],
  ])
  // The code that's live now shows every row here to the public, so what's typed on members waits.
  expect(await query(db, 'SELECT count(*)::int FROM members WHERE calling IS NOT NULL')).toEqual([[4]])
  // The code that was live before the deploy still works, and what it adds stays private.
  await db.exec(`INSERT INTO leaders (ward_id, name, calling) VALUES (1, 'New', 'Clerk'); UPDATE members SET calling = 'x' WHERE id = 1;`)
  expect(await query(db, "SELECT listed FROM leaders WHERE name = 'New'")).toEqual([[false]])
})
