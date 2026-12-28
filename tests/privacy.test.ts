import { readdirSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import {
  appointmentTypeLeaders,
  appointmentTypes,
  events,
  heGroupMembers,
  heGroups,
  leaderHours,
  leaders,
  members,
} from '../server/schema.ts'
import { addDays, wardInstant, wardToday, weekday } from '../shared/time.ts'
import { call, form, json, leader, png, resetDatabase } from './helpers.ts'

beforeEach(resetDatabase)

const files = () => readdirSync(process.env.UPLOAD_DIR!)

describe('what the public can see', () => {
  it('hides private phones, emails and home addresses everywhere', async () => {
    await db.insert(leaders).values([
      { wardId: 1, name: 'Private', listed: true, calling: 'Clerk', phone: '801-555-0001', email: 'private@example.com' },
      { wardId: 1, name: 'Jordan Unlisted', calling: 'Teacher', phone: '801-555-0004', contactPublic: true, featured: true },
      { wardId: 1, name: 'Public', listed: true, calling: 'Bishop', phone: '801-555-0002', contactPublic: true },
    ])
    await db.insert(events).values({ wardId: 1, date: '2027-01-01', title: 'Games', location: 'Secret Apt 31', locationPrivate: true })
    const [group] = await db.insert(heGroups).values({ wardId: 1, name: 'Group 1', semester: 'Winter' }).returning()
    await db.insert(heGroupMembers).values({ wardId: 1, groupId: group.id, name: 'Sam', apartment: 'Secret Apt 12' })

    let seen = ''
    for (const path of ['/api/home', '/api/leaders', '/api/events', '/api/calendar/ward.ics', '/api/hegroups']) {
      seen += await (await call('GET', path)).text()
    }
    expect(seen).toContain('801-555-0002')
    expect(seen).toContain('Games')
    expect(seen).toContain('Sam')
    for (const secret of ['801-555-0001', 'private@example.com', 'Secret Apt', 'Jordan Unlisted', '801-555-0004', 'Teacher']) expect(seen).not.toContain(secret)
  })

  it('shows only the chosen fields about a leader', async () => {
    const [sam] = await db.insert(members).values({ wardId: 1, name: 'Sam' }).returning()
    await db.insert(leaders).values({ wardId: 1, name: 'Sam', memberId: sam.id, calling: 'Clerk', area: 'bishopric', listed: true, since: '2026-01-04' })
    const fields = ['bio', 'calling', 'contactPublic', 'email', 'featured', 'id', 'name', 'phone', 'sortOrder']
    const [fromList] = await json('GET /api/leaders')
    const [fromHome] = (await json('GET /api/home')).leaders
    for (const seen of [fromList, fromHome]) expect(Object.keys(seen).sort()).toEqual(fields)
  })

  it('lets anyone follow the ward calendar, with only what the site shows', async () => {
    await db.insert(events).values([
      { wardId: 1, date: '2027-01-01', startTime: '19:00', title: 'Games', location: 'Secret Apt 31', locationPrivate: true },
      { wardId: 1, date: '2027-01-02', title: 'Temple Trip', location: 'City Center Temple' },
      { wardId: 1, date: '2027-01-03', startTime: '10:00', endTime: '11:30', title: 'Church' },
    ])
    const res = await call('GET', '/api/calendar/ward.ics')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/calendar')
    const file = await res.text()
    expect(file).toContain('X-WR-CALNAME:Test Ward\r\n')
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(3)
    expect(file).toContain('DTSTART:20270102T020000Z\r\nDURATION:PT1H\r\nSUMMARY:Games\r\n')
    expect(file).toContain('DTSTART;VALUE=DATE:20270102\r\n')
    expect(file).toContain('LOCATION:City Center Temple\r\n')
    expect(file).toContain('DTSTART:20270103T170000Z\r\nDTEND:20270103T183000Z\r\n')
    expect(file.match(/TRANSP:TRANSPARENT/g)).toHaveLength(3)
    expect(file).not.toContain('Secret Apt')
  })

  it('shows open appointment times, never who booked or which times are taken', async () => {
    const day = addDays(wardToday(), 7)
    const [bishop] = await db
      .insert(leaders)
      .values({ wardId: 1, name: 'Lee', calling: 'Bishop', phone: '801-555-0009', takesAppointments: true, breakMinutes: 5 })
      .returning()
    const [type] = await db.insert(appointmentTypes).values({ wardId: 1, slug: 'bishop', name: 'Bishop' }).returning()
    await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: type.id, leaderId: bishop.id })
    await db.insert(leaderHours).values({ wardId: 1, leaderId: bishop.id, weekday: weekday(day), starts: '13:00', ends: '15:00' })
    const startsAt = wardInstant(day, '13:00')
    const body = { typeId: type.id, startsAt, name: 'Jordan Hidden', phone: '801-555-0008', notes: 'Secret note' }
    const { manageToken } = await json('POST /api/appointments/book', { body })
    const seen = await (await call('GET', '/api/appointments/slots')).text()
    expect(JSON.parse(seen).times.length).toBeGreaterThan(0)
    for (const secret of ['Jordan Hidden', '801-555', 'Secret note', manageToken, startsAt.toISOString(), 'breakMinutes', 'busy']) {
      expect(seen).not.toContain(secret)
    }
    const home = await (await call('GET', '/api/home')).text()
    expect(home).not.toContain('breakMinutes')
  })

  it('shows how many people joined a post, not who or the manage token', async () => {
    const post = { host: 'Alex', activity: 'Bowling', guySpots: 1, girlSpots: 1, meetAt: 'Lobby' }
    const { id, manageToken } = await json('POST /api/datenight', { body: post })
    await call('POST', `/api/datenight/${id}/join`, { body: { name: 'Jordan Hidden', gender: 'guy' } })
    const seen = await (await call('GET', '/api/datenight')).text()
    expect(JSON.parse(seen)[0]).toMatchObject({ guysJoined: 1, girlsJoined: 0 })
    expect(seen).not.toContain('Jordan Hidden')
    expect(seen).not.toContain(manageToken)
  })
})

it('never tells someone booking whether the ward knows their number', async () => {
  const day = addDays(wardToday(), 7)
  const [bishop] = await db.insert(leaders).values({ wardId: 1, name: 'Lee', calling: 'Bishop', takesAppointments: true }).returning()
  const [type] = await db.insert(appointmentTypes).values({ wardId: 1, slug: 'bishop', name: 'Bishop' }).returning()
  await db.insert(appointmentTypeLeaders).values({ wardId: 1, typeId: type.id, leaderId: bishop.id })
  await db.insert(leaderHours).values({ wardId: 1, leaderId: bishop.id, weekday: weekday(day), starts: '13:00', ends: '15:00' })
  await db.insert(members).values({ wardId: 1, name: 'Taylor Hidden', phone: '801-555-0003', mobile: '+18015550003' })
  const book = async (clock: string, phone: string) => {
    const body = { typeId: type.id, startsAt: wardInstant(day, clock), name: 'Someone', phone, textsOk: true }
    const booked = await json('POST /api/appointments/book', { body })
    const managed = await (await call('GET', `/api/appointments/manage/${booked.manageToken}`)).json()
    return { booked, managed }
  }
  const known = await book('13:00', '801-555-0003')
  const unknown = await book('14:00', '801-555-0004')
  expect(JSON.stringify(known)).not.toContain('Taylor Hidden')
  expect(Object.keys(known.booked)).toEqual(Object.keys(unknown.booked))
  expect(Object.keys(known.managed as object)).toEqual(Object.keys(unknown.managed as object))
  expect(known.booked.texted).toBe(unknown.booked.texted)
})

describe('ward surveys', () => {
  it('waits for a leader before adding anyone to the directory', async () => {
    const { cookie } = await leader('clerk')
    const body = form({ fullName: 'Taylor', phone: '801-555-0003', photo: png('survey') })
    expect((await call('POST', '/api/survey', { body })).status).toBe(200)
    expect(await db.select().from(members)).toHaveLength(0)

    const [survey] = await json('GET /api/portal/surveys', { cookie })
    expect(survey).toMatchObject({ status: 'pending', payload: { fullName: 'Taylor' } })
    const photoUrl = survey.photoUrl!
    expect((await call('GET', photoUrl)).status).toBe(404)
    expect((await call('GET', photoUrl, { cookie })).status).toBe(200)

    const add = () => call('POST', `/api/portal/surveys/${survey.id}/add`, { cookie })
    expect((await add()).status).toBe(200)
    expect((await add()).status).toBe(409)
    const rows = await db.select().from(members)
    expect(rows).toMatchObject([{ name: 'Taylor', phone: '801-555-0003', photoUrl: survey.photoUrl }])

    // Removing the member removes the survey answers and the photo too.
    expect(files()).toHaveLength(1)
    expect((await call('DELETE', `/api/portal/members/${rows[0].id}`, { cookie })).status).toBe(200)
    expect(await json('GET /api/portal/surveys', { cookie })).toEqual([])
    expect(files()).toHaveLength(0)
  })
})

describe('photos', () => {
  it('stay private until approved, and are deleted for good', async () => {
    const { cookie } = await leader('activities')
    const sent = await call('POST', '/api/photos', { body: form({ activity: 'Hike', submitter: 'Sender', photo: png('gallery') }) })
    expect(await sent.json()).toEqual({ ok: true, pending: true })
    expect(await json('GET /api/photos')).toEqual([])
    const [photo] = await json('GET /api/portal/photos', { cookie })
    expect((await call('GET', photo.url)).status).toBe(404)

    await call('POST', `/api/portal/photos/${photo.id}/approve`, { cookie })
    expect(await json('GET /api/photos')).toMatchObject([{ activity: 'Hike', submitter: null }])
    const file = await call('GET', photo.url)
    expect(file.headers.get('content-type')).toBe('image/png')
    expect(file.headers.get('x-content-type-options')).toBe('nosniff')

    await call('DELETE', `/api/portal/photos/${photo.id}`, { cookie })
    expect((await call('GET', photo.url)).status).toBe(404)
    expect(files()).toHaveLength(0)
  })

  it('must really be images and fit the size limit', async () => {
    const fake = new File(['<script>alert(1)</script>'], 'photo.png', { type: 'image/png' })
    expect((await call('POST', '/api/photos', { body: form({ photo: fake }) })).status).toBe(400)
    const large = png('x'.repeat(4 * 1024 * 1024))
    expect((await call('POST', '/api/photos', { body: form({ photo: large }) })).status).toBe(400)
    expect(files()).toHaveLength(0)
  })

  it('cannot be used to read other files', async () => {
    const { cookie } = await leader('bishopric')
    for (const name of ['..%2F..%2F.env', '.env', 'a.svg']) {
      expect((await call('GET', `/api/uploads/${name}`, { cookie })).status).toBe(404)
    }
  })

  it('hides member photos from leaders who don’t manage members', async () => {
    const { cookie } = await leader('activities')
    await call('POST', '/api/survey', { body: form({ fullName: 'Taylor', photo: png('member') }) })
    const [name] = files()
    expect((await call('GET', `/api/uploads/${name}`, { cookie })).status).toBe(404)
  })
})
