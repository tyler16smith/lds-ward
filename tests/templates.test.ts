import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../server/app.ts'
import { db } from '../server/db.ts'
import { appointmentTypeLeaders, appointmentTypes, events, leaders, members, outreach, outreachRepeats, shortLinks, textMessages, wards } from '../server/schema.ts'
import { bookedText, cancelledText, movedText, reminderText } from '../shared/appointmentTexts.ts'
import { fillIn, measure } from '../shared/outreach.ts'
import { fitsType, otherLinks, pageAbout, seemsAbout, TEMPLATE_KEYS, templateOf, templatesFor, type TemplateKey } from '../shared/templates.ts'
import { NUMBER_GROUPS, signature, wholeText } from '../shared/texting.ts'
import { addDays, sayDate, wardInstant, wardToday } from '../shared/time.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { bird, NUMBERS, SITE, startBird, textIn } from './bird.ts'
import { call, json, leader, linkIn, resetDatabase, signUpPhones } from './helpers.ts'

const LINK = `https://ldsward.app/s/${'x'.repeat(11)}`
// The longest a date and a time get.
const WHEN = { date: 'Wed, Sep 30', time: '12:30 PM', link: LINK }

describe('templates', () => {
  it('each fit in one text with the longest ward name and the line about STOP', () => {
    expect(LINK).toHaveLength(33)
    for (const key of TEMPLATE_KEYS) {
      const { body, groups } = templateOf(key)
      for (const group of groups) {
        for (const smsName of ['Twenty Letters Ward1', 'Twenty Letters  Ward']) {
          const about = { smsName, group, first: false, toldStop: false }
          const text = wholeText(fillIn(body, WHEN), about)
          expect(measure(text), `${key}: ${text}`).toMatchObject({ texts: 1, unusual: [] })
          expect(measure(wholeText(fillIn(body, WHEN), { ...about, first: true })).texts, key).toBeLessThanOrEqual(2)
        }
      }
    }
  })

  it('are only offered to the group whose number sends them', () => {
    expect(templatesFor(null)).toContain('ward_activity')
    expect(templatesFor(null)).not.toContain('ministering_interview')
    expect(templatesFor('relief_society')).toEqual([
      'ministering_interview', 'presidency_invite', 'ministering_reminder', 'org_activity',
    ])
    // The ones about appointments go out by themselves.
    for (const who of [null, 'elders_quorum'] as const) expect(templatesFor(who)).not.toContain('appointment_reminder')
  })

  it('go only with an appointment they’re about', () => {
    expect(fitsType('tithing_declaration', 'tithing', null)).toBe(true)
    expect(fitsType('tithing_declaration', 'ministering', null)).toBe(false)
    // A type a ward adds gets the general words.
    expect(fitsType('appointment_invite', 'something_new', null)).toBe(true)
    expect(fitsType('presidency_invite', 'something_new', 'relief_society')).toBe(true)
    expect(fitsType('ministering_reminder', 'ministering', 'relief_society')).toBe(false)
    expect(fitsType('ministering_reminder', null, 'relief_society')).toBe(true)
    expect(fitsType('tithing_declaration', null, null)).toBe(false)
  })

  it('say when an appointment is, and never what it’s for', () => {
    const at = wardInstant('2027-01-10', '13:30')
    expect([bookedText, movedText, reminderText, cancelledText].map((text) => text(at, LINK).body)).toEqual([
      `You're booked for Sun, Jan 10 at 1:30 PM. Details: ${LINK}`,
      `Your appointment was changed. New time: ${LINK}`,
      `Reminder: your appointment is Sun, Jan 10 at 1:30 PM. Details: ${LINK}`,
      `Your Sun, Jan 10 appointment is canceled. Rebook: ${LINK}`,
    ])
  })
})

describe('what a phone shows', () => {
  const about = { smsName: 'Orchard 7th', group: 'elders_quorum', first: false, toldStop: true } as const
  it('has the right format each time', () => {
    expect(wholeText('Hi', { ...about, first: true, toldStop: false })).toBe(
      'Orchard 7th EQ: Hi Save this number as Orchard 7th Elders Quorum. Reply STOP to opt out.',
    )
    expect(wholeText('Hi', about)).toBe('Orchard 7th EQ: Hi')
    expect(wholeText('Hi', { ...about, toldStop: false })).toBe('Orchard 7th EQ: Hi Reply STOP to opt out.')
    expect(wholeText('Hi', { ...about, author: 'Smith, Jane' })).toBe('Orchard 7th EQ: Hi - Jane S.')
    expect(wholeText('Hi', { ...about, author: 'Jane Smith', talking: true })).toBe('Hi')
    expect(wholeText('Hi', { ...about, talking: true, severalWards: true })).toBe('Orchard 7th EQ: Hi')
  })

  it('names each group, and never says “Ward Ward”', () => {
    const from = (smsName: string) => NUMBER_GROUPS.map((group) => wholeText('Hi', { ...about, smsName, group }))
    expect(from('Orchard 7th')).toEqual(['Orchard 7th Exec Sec: Hi', 'Orchard 7th EQ: Hi', 'Orchard 7th RS: Hi', 'Orchard 7th Ward: Hi'])
    expect(from('Orchard 7th Ward').at(-1)).toBe('Orchard 7th Ward: Hi')
    expect(wholeText('Hi', { ...about, smsName: 'Elm Ward', group: 'ward', first: true })).toContain('Save this number as Elm Ward.')
  })

  it('swaps fancy punctuation for plain', () => {
    expect(wholeText('It’s “on” — come…', about)).toBe('Orchard 7th EQ: It\'s "on" - come...')
  })

  it('signs with a first name and an initial', () => {
    expect(['Jane Smith', 'Smith, Jane', 'Jane Ann Smith', 'Jane'].map(signature)).toEqual(['Jane S.', 'Jane S.', 'Jane S.', 'Jane'])
  })
})

describe('checking what a leader wrote', () => {
  it('finds links to other sites', () => {
    const found = (text: string) => otherLinks(text, 'ldsward.app')
    expect(found('See https://ldsward.app/s/abc, or ldsward.app')).toEqual([])
    expect(found('See bit.ly/abc and https://example.com/x.')).toEqual(['bit.ly/abc', 'https://example.com/x'])
    expect(found('Go to www.example.com!')).toEqual(['www.example.com'])
    expect(found('https://ldsward.app.example.com/s/abc https://ldsward.app@example.com')).toHaveLength(2)
    expect(found('Come at 7.30 e.g. after dinner. See you there.Bring a chair')).toEqual([])
  })

  it('notices selling, raising money and politics', () => {
    expect(seemsAbout('Buy my old couch, for sale. Venmo me')).toEqual(['selling something'])
    expect(seemsAbout('Help with the fundraiser')).toEqual(['raising money'])
    expect(seemsAbout('Vote for Sam')).toEqual(['politics'])
    expect(seemsAbout('Ward dinner on Friday')).toEqual([])
  })

  it('leaves out the time when an event has none', () => {
    expect(fillIn('Ward activity {date} at {time}. Details: {link}', { date: 'Fri', time: null })).toBe('Ward activity Fri. Details: {link}')
    expect(pageAbout('/calendar?event=12')).toEqual({ eventId: 12, date: null })
  })
})

describe('sending', () => {
  let memberIds: number[]
  let eventId: number
  const PHONE = '+18015550101'
  const day = addDays(wardToday(), 7)
  const said = sayDate(wardInstant(day, '12:00'))

  beforeEach(async () => {
    await resetDatabase()
    // Noon, when lists can go out.
    vi.useFakeTimers({ toFake: ['Date'], now: wardInstant(wardToday(), '12:00') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await startBird()
    const person = { wardId: 1, name: 'Person1 Test', phone: '801-555-0101', mobile: PHONE, organization: 'elders_quorum' } as const
    memberIds = (await db.insert(members).values(person).returning()).map((m) => m.id)
    await signUpPhones([PHONE])
    ;[{ id: eventId }] = await db.insert(events).values({ wardId: 1, title: 'Dinner', date: day, startTime: '19:00' }).returning()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  async function send(cookie: string, body: object) {
    const list = { requestKey: crypto.randomUUID(), audience: 'Everyone', memberIds, ...body }
    const res = await call('POST', '/api/portal/outreach', { cookie, body: list })
    if (res.status !== 200) return { status: res.status, error: ((await res.json()) as { error: string }).error }
    const { id } = (await res.json()) as { id: number }
    await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })
    return { status: 200, id, text: bird.sent.at(-1)!.text, from: bird.sent.at(-1)!.from }
  }
  const start = (key: TemplateKey) => ({ template: key, body: templateOf(key).body })

  it('sends each of the bishopric’s templates from the right number, with a link that works', async () => {
    const { cookie } = await leader('bishopric')
    const wants: [TemplateKey, object, string, string][] = [
      ['ward_activity', { eventId }, `Ward activity ${said} at 7:00 PM. Details: `, `/calendar?event=${eventId}`],
      ['ward_activity_reminder', { eventId }, `Reminder: ward activity ${said} at 7:00 PM. Details: `, `/calendar?event=${eventId}`],
      ['schedule_change', { date: day }, `Church meeting times changed for ${said}. Details: `, `/calendar?date=${day}`],
      ['event_canceled', { date: day }, `The event on ${said} is canceled. Details: `, `/calendar?date=${day}`],
      ['announcement', {}, 'New ward announcement: ', '/'],
    ]
    for (const [i, [key, about, words, opens]] of wants.entries()) {
      const { text, from } = await send(cookie, { ...start(key), ...about })
      expect(from).toBe(NUMBERS.ward)
      expect(text).toMatch(new RegExp(`^Test Ward: ${words}${SITE}/s/\\w{11}${i === 0 ? ' Save this number as Test Ward\\. Reply STOP to opt out\\.' : ''}$`))
      expect(await linkIn(text!)).toBe(`${SITE}/${FIRST_WARD}${opens}`)
    }
    // Two about one event share a link.
    expect(await db.select().from(shortLinks)).toHaveLength(3)
    const [saved] = await db.select().from(textMessages)
    expect(saved).toMatchObject({ template: 'ward_activity', templateVersion: 1, edited: false, category: 'activities' })
  })

  it('sends a presidency’s from its own number', async () => {
    const { cookie } = await leader('elders_quorum')
    expect((await send(cookie, start('ministering_reminder'))).text).toMatch(/^Test EQ: A friendly reminder to reach out .* Save this number as Test Elders Quorum\. Reply STOP to opt out\.$/)
    expect(await send(cookie, { ...start('org_activity'), eventId })).toMatchObject({ from: NUMBERS.elders_quorum, text: expect.stringMatching(/^Test EQ: You're invited to an activity/) })
    expect((await send(cookie, start('announcement'))).status).toBe(400)
  })

  it('sends each one that invites people to book, with their own link', async () => {
    const { cookie: bishop } = await leader('bishopric')
    const { cookie: elders } = await leader('elders_quorum')
    const callings = [{ wardId: 1, name: 'A', calling: 'Bishop' }, { wardId: 1, name: 'B', calling: 'President', organization: 'elders_quorum' as const }]
    await db.insert(leaders).values(callings.map((c) => ({ ...c, takesAppointments: true })))
    await db.insert(appointmentTypes).values(['tithing', 'ministering', 'other_leader', 'visit'].map((slug) => ({ wardId: 1, slug, name: slug, minutes: 30 })))
    await db.insert(appointmentTypeLeaders).values([[1, 1], [2, 1], [3, 1], [2, 2], [4, 2]].map(([typeId, leaderId]) => ({ wardId: 1, typeId, leaderId })))
    for (const [cookie, key, typeId, from] of [
      [bishop, 'appointment_invite', 3, 'Exec Sec'], [bishop, 'tithing_declaration', 1, 'Exec Sec'],
      [elders, 'ministering_interview', 2, 'EQ'], [elders, 'presidency_invite', 4, 'EQ'],
    ] as const) {
      expect((await send(cookie, start(key))).error).toBe('Choose what to invite them to book.')
      const { text } = await send(cookie, { ...start(key), typeId })
      expect(text!.startsWith(`Test ${from}: ${templateOf(key).body.replace('{link}', '')}`), text).toBe(true)
      expect(await linkIn(text!)).toMatch(/\/b\/\w{16}$/)
    }

    // Words about one appointment never go with a link to another, whether saved, tested or changed later.
    const sent = bird.sent.length
    const mismatch = expect.stringContaining('doesn’t match what its link books')
    for (const [cookie, key, typeId] of [
      [bishop, 'tithing_declaration', 2], [bishop, 'appointment_invite', 1],
      [elders, 'ministering_interview', 4], [elders, 'presidency_invite', 2], [elders, 'ministering_reminder', 2],
    ] as const) {
      expect(await send(cookie, { ...start(key), typeId }), key).toEqual({ status: 400, error: mismatch })
      expect((await send(cookie, { template: key, body: 'My own words {link}', typeId })).error, key).toEqual(mismatch)
      const test = await call('POST', '/api/portal/outreach/test', { cookie, body: { ...start(key), typeId, memberId: memberIds[0] } })
      expect([test.status, await test.json()], key).toEqual([400, { error: mismatch }])
    }
    const nextOn = addDays(wardToday(), 30)
    const rule = { who: 'all', changed: [], notBooked: null, withinDays: 0, months: 1, week: null, nextOn, audience: 'Everyone' }
    await send(bishop, { ...start('tithing_declaration'), typeId: 1, repeat: rule })
    const [repeat] = await db.select().from(outreachRepeats)
    const change = (typeId: number) =>
      call('PUT', `/api/portal/outreach/repeats/${repeat.id}`, { cookie: bishop, body: { ...start('tithing_declaration'), typeId, ...rule, was: nextOn } })
    expect((await change(2)).status).toBe(400)
    expect((await change(1)).status).toBe(200)
    expect(bird.sent).toHaveLength(sent + 1)
  })

  it('signs a leader’s own words, and saves what they started from', async () => {
    const { cookie } = await leader('bishopric')
    const { text } = await send(cookie, { body: 'Hi {first name}, it’s snowing', category: 'schedule' })
    expect(text).toMatch(/^Test Ward: Hi Person1, it's snowing - \S+( \w\.)? Save this number/)
    const { id } = await send(cookie, { template: 'announcement', body: 'Big news: {link}' })
    const [list] = await db.select().from(outreach).where(eq(outreach.id, id!))
    expect(list).toMatchObject({ template: 'announcement', templateVersion: 1, edited: true, body: 'Big news: {link}', page: '/', category: 'announcements' })
    expect(bird.sent.at(-1)!.text).toMatch(/^Test Ward: Big news: \S+ - \S+/)
  })

  it('says how to stop again about once a month', async () => {
    const { cookie } = await leader('bishopric')
    await send(cookie, start('announcement'))
    expect((await send(cookie, start('announcement'))).text).not.toContain('STOP')
    await db.update(textMessages).set({ createdAt: sql`created_at - interval '31 days'` })
    const { text } = await send(cookie, start('announcement'))
    expect(text).toMatch(/Reply STOP to opt out\.$/)
    expect(text).not.toContain('Save this number')
  })

  it('refuses links to other sites, and messages that are too long', async () => {
    const { cookie } = await leader('bishopric')
    expect((await send(cookie, { body: 'See bit.ly/abc' })).error).toContain('bit.ly/abc')
    expect((await send(cookie, { body: 'a'.repeat(460) })).error).toBe('This is 4 texts long. Shorten it to fit in 3.')
    expect((await send(cookie, { body: 'Come on {date}' })).status).toBe(400)
    expect((await send(cookie, { body: 'See {link}' })).status).toBe(400)
    expect(bird.sent).toEqual([])
  })

  it('sends only unchanged templates while free-form is off', async () => {
    const { cookie } = await leader('bishopric')
    const waiting = await call('POST', '/api/portal/outreach', { cookie, body: { requestKey: crypto.randomUUID(), audience: 'x', memberIds, body: 'My own words' } })
    const { id } = (await waiting.json()) as { id: number }
    await textIn(PHONE, 'Hello?', { to: 'ward' })
    const [{ id: thread }] = (await json('GET /api/portal/messages', { cookie })).threads
    vi.stubEnv('FREEFORM_SMS_ENABLED', 'off')
    expect((await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })).status).toBe(409)
    expect((await call('POST', `/api/portal/messages/${thread}`, { cookie, body: { body: 'Hi' } })).status).toBe(409)
    expect((await send(cookie, { body: 'My own words' })).status).toBe(409)
    expect((await send(cookie, { template: 'announcement', body: 'My own words {link}' })).status).toBe(409)
    expect((await call('POST', '/api/portal/outreach/test', { cookie, body: { body: 'Mine', memberId: memberIds[0] } })).status).toBe(409)
    expect(bird.sent).toEqual([])
    expect((await send(cookie, start('announcement'))).status).toBe(200)
    expect(bird.sent).toHaveLength(1)
    // A mistyped setting is meant to turn it off.
    vi.stubEnv('FREEFORM_SMS_ENABLED', 'offf')
    expect((await send(cookie, { body: 'My own words' })).status).toBe(409)
  })

  it('says which ward in every text to someone in two', async () => {
    const { cookie } = await leader('bishopric')
    await textIn(PHONE, 'Hello', { to: 'ward' })
    const [{ id }] = (await json('GET /api/portal/messages', { cookie })).threads
    const reply = async (body: string) => {
      await call('POST', `/api/portal/messages/${id}`, { cookie, body: { body } })
      return bird.sent.at(-1)!.text
    }
    expect(await reply('Hi')).toMatch(/^Test Ward: Hi - .*Save this number/)
    expect(await reply('Come at 7')).toBe('Come at 7')
    const [other] = await db.insert(wards).values({ slug: 'orchard-7', texting: true, smsName: 'Orchard 7th' }).returning()
    await db.execute(sql`INSERT INTO text_signups (ward_id, mobile, agreed_at) VALUES (${other.id}, ${PHONE}, now())`)
    expect(await reply('Or 8')).toBe('Test Ward: Or 8')
  })

  it('sends wrong and expired links to a page that says so, and limits guessing', async () => {
    const { cookie } = await leader('bishopric')
    const { text } = await send(cookie, start('announcement'))
    const path = /\/s\/\w{11}/.exec(text!)![0]
    const open = async (at: string) => {
      const res = await app.request(at)
      expect([res.status, res.headers.get('referrer-policy'), res.headers.get('cache-control')]).toEqual([302, 'no-referrer', 'no-store'])
      return res.headers.get('location')
    }
    for (let i = 0; i < 40; i++) expect(await open(path)).toBe(`${SITE}/${FIRST_WARD}/`)
    await db.update(shortLinks).set({ expiresAt: new Date(Date.now() - 1000) })
    expect(await open(path)).toBe(`${SITE}/ended`)
    await db.update(shortLinks).set({ expiresAt: new Date(Date.now() + 100000) })
    for (let i = 0; i < 30; i++) await open('/s/aaaaaaaaaaa')
    expect(await open(path)).toBe(`${SITE}/ended`)
  })
})
