import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import { leaders, members, textThreads } from '../server/schema.ts'
import { memberInput } from '../shared/inputs.ts'
import { guessColumns, looksLikeEmail, matchMembers, MAX_IMPORT, parseCsv, readBirthday, readRows } from '../shared/memberImport.ts'
import { call, json, leader, resetDatabase } from './helpers.ts'

const readCsv = (text: string) => {
  const table = parseCsv(text)
  return readRows(table, guessColumns(table[0]))
}

describe('reading a CSV', () => {
  it('handles quotes, commas and line breaks inside cells, and any line ending', () => {
    expect(parseCsv('\uFEFFName,Calling\r\n"Jones, Sam","Said ""hi""\nthere"\r\nAna,')).toEqual([
      ['Name', 'Calling'],
      ['Jones, Sam', 'Said "hi"\nthere'],
      ['Ana', ''],
    ])
    expect(parseCsv('Name;Phone\nSam;1')).toEqual([['Name', 'Phone'], ['Sam', '1']])
    expect(parseCsv('Name\tPhone\nSam\t1\n')).toEqual([['Name', 'Phone'], ['Sam', '1']])
  })

  it('finds columns by their headings, and reads each kind of value', () => {
    const { rows, nameless } = readCsv(
      [
        'Preferred Name,Address,Birth Date,Gender,Individual Phone,E-mail',
        '"Jones, Sam",1 Main St,17 May 2004,M,(801) 555-0101,Sam@example.com',
        ',,,,,',
        ',2 Main St,,F,,',
        '"Lee, Ana",,2/30/2004,F,555,nope',
      ].join('\n'),
    )
    expect(rows[0]).toEqual({
      row: 2,
      member: {
        name: 'Sam Jones',
        phone: '(801) 555-0101',
        email: 'Sam@example.com',
        birthday: '2004-05-17',
        calling: null,
        gender: 'man',
        organization: 'elders_quorum',
      },
      notes: [],
    })
    expect(rows[1]).toMatchObject({ row: 5, member: { name: 'Ana Lee', email: null, birthday: '2/30/2004' } })
    expect(rows[1].notes).toHaveLength(3)
    expect(nameless).toEqual([4])
    expect(JSON.stringify(rows)).not.toContain('Main St')
  })

  it('joins first and last names, and keeps an organization that differs from gender', () => {
    const { rows } = readCsv('First Name,Last Name,Sex,Organization\nSam,Jones,male,Relief Society')
    expect(rows[0].member).toMatchObject({ name: 'Sam Jones', gender: 'man', organization: 'relief_society' })
  })

  it('reads birthdays only when they’re clearly one date', () => {
    const read = (typed: string) => readBirthday(typed, '2027-01-05')
    for (const typed of ['2004-05-17', '5/17/2004', '05/17/04', '17 May 2004', '17-May-2004', 'May 17, 2004']) {
      expect(read(typed), typed).toBe('2004-05-17')
    }
    expect(read('5/17/99')).toBe('1999-05-17')
    for (const typed of ['', 'May 17', '17/5/2004', '2/30/2004', '2030-01-01']) expect(read(typed), typed).toBeNull()
  })

  it('never lets through an email the API would refuse', () => {
    for (const email of ['a@b.co', 'a.b+c@d-e.org', 'a@b', '.a@b.co', 'a..b@c.co', 'a b@c.co', 'a@-b.co', 'é@b.co']) {
      expect(looksLikeEmail(email), email).toBe(memberInput.safeParse({ name: 'Sam', email }).success)
    }
  })
})

describe('matching', () => {
  const sam = { name: 'Sam Jones', phone: '801-555-0101', email: 'sam@example.com' }
  const status = (person: object, list = [sam]) => matchMembers([{ name: 'Sam Jones', ...person }], list)[0].status

  it('needs a name and a phone or email to call someone listed', () => {
    expect(status({ phone: '+1 (801) 555-0101' })).toBe('listed')
    expect(status({ name: 'SAM David Jones', email: 'SAM@example.com' })).toBe('listed')
    expect(status({ name: 'Eve Jones', phone: '8015550101' })).toBe('check')
    expect(status({ phone: '801-555-0199' })).toBe('check')
    expect(status({ name: 'Ana Lee', phone: '801-555-0199' })).toBe('new')
  })

  it('finds the same person twice in a file, but not two people with one name', () => {
    const statuses = (...people: { name: string; phone?: string }[]) => matchMembers(people, []).map((m) => m.status)
    expect(statuses({ name: 'Ana Lee', phone: '8015550102' }, { name: 'ana lee' })).toEqual(['new', 'repeat'])
    expect(statuses({ name: 'Ana Lee', phone: '8015550102' }, { name: 'Ana Lee', phone: '8015550103' })).toEqual(['new', 'new'])
  })
})

describe('importing', () => {
  beforeEach(resetDatabase)
  const key = 'POST /api/portal/members/import'

  it('adds new people without consent, whatever the request says', async () => {
    const { cookie } = await leader('clerk')
    const person = { name: 'Sam Jones', phone: '801-555-0101', textConsent: true, textConsentAt: '2027-01-01T00:00:00Z' }
    expect(await json(key, { cookie, body: { members: [person, { name: 'Ana Lee' }] } })).toEqual({ added: 2, skipped: 0 })
    expect(await db.select().from(members).orderBy(members.id)).toMatchObject([
      { name: 'Sam Jones', mobile: '+18015550101', textConsentAt: null, textConsentSource: null, textConsentBy: null },
      { name: 'Ana Lee', mobile: null, textConsentAt: null },
    ])
  })

  it('skips and never changes people already listed', async () => {
    const { cookie } = await leader('clerk')
    const body = { name: 'Sam Jones', phone: '801-555-0101', textConsent: true }
    await json('POST /api/portal/members', { cookie, body })
    const before = await db.select().from(members)
    const people = [{ name: 'Sam Jones', phone: '8015550101', calling: 'Clerk' }, { name: 'Sam Jones' }]
    expect(await json(key, { cookie, body: { members: people } })).toEqual({ added: 0, skipped: 2 })
    expect(await db.select().from(members)).toEqual(before)
    expect(await db.select().from(leaders)).toEqual([])
  })

  it('adds callings that only leaders see, and links people already listed with the same one', async () => {
    const { cookie } = await leader('clerk')
    await db.insert(leaders).values([
      { wardId: 1, name: 'al fox', calling: 'Ward Clerk', listed: true, sortOrder: 4 },
      { wardId: 1, name: 'Ana Lee', calling: 'Bishop', listed: true },
      { wardId: 1, calling: 'Teacher', listed: true },
    ])
    const people = [
      { name: 'Al Fox', calling: 'ward clerk' },
      { name: 'Ana Lee', calling: 'Teacher' },
      { name: 'Eve Ray', calling: 'Relief Society Secretary' },
      { name: 'Bo Orr' },
    ]
    expect(await json(key, { cookie, body: { members: people } })).toEqual({ added: 4, skipped: 0 })
    const id = Object.fromEntries((await db.select().from(members)).map((member) => [member.name, member.id]))
    const rows = await db.select().from(leaders).orderBy(leaders.id)
    expect(rows.map((row) => [row.name, row.calling, row.memberId, row.area, row.listed, row.sortOrder])).toEqual([
      ['Al Fox', 'Ward Clerk', id['Al Fox'], 'other', true, 4],
      ['Ana Lee', 'Bishop', null, 'other', true, 0],
      ['TBD', 'Teacher', null, 'other', true, 0],
      ['Ana Lee', 'Teacher', id['Ana Lee'], 'other', false, 5],
      ['Eve Ray', 'Relief Society Secretary', id['Eve Ray'], 'relief_society', false, 5],
    ])
    // Sending it again adds nothing twice.
    expect(await json(key, { cookie, body: { members: people } })).toEqual({ added: 0, skipped: 4 })
    expect(await db.select().from(leaders)).toHaveLength(5)
  })

  it('leaves callings out for leaders who can’t change them', async () => {
    const { cookie } = await leader('secretary')
    expect(await json(key, { cookie, body: { members: [{ name: 'Sam', calling: 'Teacher' }] } })).toEqual({ added: 1, skipped: 0 })
    expect(await db.select().from(leaders)).toEqual([])
  })

  it('adds a possible match once a leader says they’re someone else, but only once', async () => {
    const { cookie } = await leader('clerk')
    const { id } = await json('POST /api/portal/members', { cookie, body: { name: 'Sam Jones' } })
    const body = { members: [{ name: 'Sam Jones', notTheSameAs: [id] }] }
    expect(await json(key, { cookie, body })).toEqual({ added: 1, skipped: 0 })
    expect(await json(key, { cookie, body })).toEqual({ added: 0, skipped: 1 })
  })

  it('adds nobody if anyone in the list is invalid', async () => {
    const { cookie } = await leader('clerk')
    const send = async (list: object[]) => (await call('POST', '/api/portal/members/import', { cookie, body: { members: list } })).status
    expect(await send([{ name: 'Sam' }, { name: 'Ana', email: 'nope' }])).toBe(400)
    expect(await send([])).toBe(400)
    expect(await send(Array.from({ length: MAX_IMPORT + 1 }, (_, i) => ({ name: `Person ${i}` })))).toBe(400)
    expect(await db.select().from(members)).toEqual([])
  })

  it('ties conversations to the one new member with that number', async () => {
    const { cookie } = await leader('clerk')
    await db.insert(textThreads).values([{ wardId: 1, mobile: '+18015550101' }, { wardId: 1, mobile: '+18015550102' }])
    const people = [
      { name: 'Sam Jones', phone: '801-555-0101' },
      { name: 'Ana Lee', phone: '801-555-0102' },
      { name: 'Eve Lee', phone: '801-555-0102' },
    ]
    expect(await json(key, { cookie, body: { members: people } })).toEqual({ added: 3, skipped: 0 })
    const [sam] = await db.select().from(members).orderBy(members.id)
    expect(await db.select().from(textThreads).orderBy(textThreads.mobile)).toMatchObject([{ memberId: sam.id }, { memberId: null }])
  })

  it('is only for leaders who manage members', async () => {
    const body = { members: [{ name: 'Sam' }] }
    expect((await call('POST', '/api/portal/members/import', { body })).status).toBe(401)
    for (const role of ['activities', 'elders_quorum', 'relief_society'] as const) {
      const { cookie } = await leader(role)
      expect((await call('POST', '/api/portal/members/import', { body, cookie })).status, role).toBe(403)
    }
  })
})
