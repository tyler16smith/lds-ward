import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import { members, portalUsers, surveyResponses } from '../server/schema.ts'
import { NEEDS_MOBILE, organizationFor, toMobile, whyNoText } from '../shared/texting.ts'
import { call, form, json, leader, resetDatabase } from './helpers.ts'

beforeEach(resetDatabase)

describe('phone numbers', () => {
  it('are stored one way however they’re typed', () => {
    for (const typed of ['8015550123', '(801) 555-0123', '801.555.0123', '+1 801 555 0123', '1-801-555-0123']) {
      expect(toMobile(typed), typed).toBe('+18015550123')
    }
  })

  it('are left alone when they aren’t clearly one US number', () => {
    for (const typed of ['', null, undefined, '555-0123', '801-555-0123 x4', '+44 20 7946 0958', '011-555-0123', '801-555-0123 or 801-555-0124']) {
      expect(toMobile(typed), String(typed)).toBeNull()
    }
  })
})

const one = async (id: number) => (await db.select().from(members).where(eq(members.id, id)))[0]

describe('consent', () => {
  it('comes from the survey only when the box is checked, dated when they sent it', async () => {
    const { cookie } = await leader('clerk')
    const send = (fields: Record<string, string>) => call('POST', '/api/survey', { body: form(fields) })
    expect((await send({ fullName: 'Agreed', phone: '801-555-0101', gender: 'woman', textConsent: 'on' })).status).toBe(200)
    expect((await send({ fullName: 'Did not', phone: '801-555-0102', gender: 'man' })).status).toBe(200)
    expect((await send({ fullName: 'Blank', phone: '', gender: '' })).status).toBe(200)
    const noNumber = await send({ fullName: 'No number', phone: '555', textConsent: 'on' })
    expect([noNumber.status, await noNumber.json()]).toEqual([400, { error: NEEDS_MOBILE }])

    const sentAt = new Date('2027-01-02T03:04:05Z')
    await db.update(surveyResponses).set({ createdAt: sentAt })
    for (const { id } of await db.select().from(surveyResponses)) await call('POST', `/api/portal/surveys/${id}/add`, { cookie })
    expect(await db.select().from(members).orderBy(members.name)).toMatchObject([
      { name: 'Agreed', organization: 'relief_society', mobile: '+18015550101', textConsentAt: sentAt, textConsentSource: 'survey' },
      { name: 'Blank', gender: null, organization: null, mobile: null, textConsentAt: null },
      { name: 'Did not', gender: 'man', organization: 'elders_quorum', textConsentAt: null, textConsentSource: null },
    ])
  })

  it('still adds surveys sent before these questions existed', async () => {
    const { cookie } = await leader('clerk')
    const old = { fullName: 'Early', phone: '801-555-0103' } as typeof surveyResponses.$inferInsert.payload
    const [survey] = await db.insert(surveyResponses).values({ wardId: 1, payload: old }).returning()
    expect((await call('POST', `/api/portal/surveys/${survey.id}/add`, { cookie })).status).toBe(200)
    expect(await db.select().from(members)).toMatchObject([{ mobile: '+18015550103', gender: null, textConsentAt: null }])
  })

  it('can be recorded by a leader, saving who did it, and taken back', async () => {
    const { account, cookie } = await leader('secretary')
    const body = { name: 'Sam', phone: '801-555-0104', textConsent: true }
    const { id } = await json('POST /api/portal/members', { cookie, body })
    const [listed] = await json('GET /api/portal/members', { cookie })
    expect(listed).toMatchObject({ textConsentSource: 'leader', textConsentBy: account.id, consentRecordedBy: account.name })
    const agreedAt = (await one(id)).textConsentAt

    // Saving the form again, or writing the same number another way, isn't a new agreement.
    const save = (change: object) => call('PUT', `/api/portal/members/${id}`, { cookie, body: change })
    expect((await save({ ...body, phone: '(801) 555-0104', birthday: '2004-05-17' })).status).toBe(200)
    expect(await one(id)).toMatchObject({ birthday: '2004-05-17', textConsentAt: agreedAt })
    expect((await save({ birthday: '' })).status).toBe(200)
    expect((await one(id)).textConsentAt).toEqual(agreedAt)

    expect((await save({ textConsent: false })).status).toBe(200)
    expect(await one(id)).toMatchObject({ mobile: '+18015550104', textConsentAt: null, textConsentSource: null, textConsentBy: null })
  })

  it('doesn’t carry over to a new number', async () => {
    const { cookie } = await leader('clerk')
    const agreedAt = new Date('2027-01-02T03:04:05Z')
    const [{ id }] = await db
      .insert(members)
      .values({ wardId: 1, name: 'Sam', phone: '801-555-0105', mobile: '+18015550105', textConsentAt: agreedAt, textConsentSource: 'survey' })
      .returning()
    const save = (change: object) => call('PUT', `/api/portal/members/${id}`, { cookie, body: change })
    expect((await save({ phone: '801-555-0106' })).status).toBe(200)
    expect(await one(id)).toMatchObject({ mobile: '+18015550106', textConsentAt: null, textConsentSource: null })

    // A leader who asked again records a new agreement, not the old date.
    await db.update(members).set({ textConsentAt: agreedAt, textConsentSource: 'survey' })
    await save({ phone: '801-555-0107', textConsent: true })
    const saved = await one(id)
    expect(saved.textConsentSource).toBe('leader')
    expect(saved.textConsentAt).not.toEqual(agreedAt)

    expect((await save({ phone: 'ask her roommate', textConsent: true })).status).toBe(400)
    expect((await save({ phone: 'ask her roommate' })).status).toBe(200)
    expect(await one(id)).toMatchObject({ mobile: null, textConsentAt: null })
  })

  it('outlives the account of the leader who recorded it', async () => {
    const { account, cookie } = await leader('secretary')
    const { id } = await json('POST /api/portal/members', { cookie, body: { name: 'Sam', phone: '801-555-0108', textConsent: true } })
    await db.delete(portalUsers).where(eq(portalUsers.id, account.id))
    expect(await one(id)).toMatchObject({ textConsentSource: 'leader', textConsentBy: null })
    expect((await one(id)).textConsentAt).not.toBeNull()
  })
})

it('says why someone can’t be texted', () => {
  const ready = { phone: '801-555-0109', mobile: '+18015550109', textConsentAt: new Date(), optedOut: false }
  expect(whyNoText(ready)).toBeNull()
  expect(whyNoText({ ...ready, textConsentAt: null })).toBe('no_consent')
  expect(whyNoText({ ...ready, optedOut: true })).toBe('opted_out')
  expect(whyNoText({ ...ready, mobile: null })).toBe('unreadable')
  expect(whyNoText({ ...ready, phone: null, mobile: null })).toBe('no_number')
})

it('refuses a gender or organization we don’t know', async () => {
  const { cookie } = await leader('clerk')
  const add = (extra: object) => call('POST', '/api/portal/members', { cookie, body: { name: 'Sam', ...extra } })
  expect((await add({ gender: 'x' })).status).toBe(400)
  expect((await add({ organization: 'x' })).status).toBe(400)
  // A leader can choose an organization that doesn't follow from gender.
  expect((await add({ gender: 'man', organization: 'relief_society' })).status).toBe(200)
  expect(organizationFor('man')).toBe('elders_quorum')
})
