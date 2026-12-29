import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import { members, surveyResponses, textSignups } from '../server/schema.ts'
import { organizationFor, toMobile, whyNoText } from '../shared/texting.ts'
import { call, form, json, leader, resetDatabase, signUpPhones } from './helpers.ts'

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
  it('never comes from a survey, a leader or an import, whatever they send', async () => {
    const { cookie } = await leader('clerk')
    const send = (fields: Record<string, string>) => call('POST', '/api/survey', { body: form(fields) })
    expect((await send({ fullName: 'Agreed', phone: '801-555-0101', gender: 'woman', textConsent: 'on' })).status).toBe(200)
    expect((await send({ fullName: 'Blank', phone: '', gender: '' })).status).toBe(200)
    // One sent before anyone signed themselves up, and one from before there was a question at all.
    const old = (payload: object) => ({ wardId: 1, payload: payload as typeof surveyResponses.$inferInsert.payload })
    await db.insert(surveyResponses).values([old({ fullName: 'Early', phone: '801-555-0103' }), old({ fullName: 'Old', phone: '801-555-0104', textConsent: true })])
    for (const { id } of await db.select().from(surveyResponses)) expect((await call('POST', `/api/portal/surveys/${id}/add`, { cookie })).status).toBe(200)
    const { id } = await json('POST /api/portal/members', { cookie, body: { name: 'Typed', phone: '801-555-0105', ...{ textConsent: true } } })
    await call('PUT', `/api/portal/members/${id}`, { cookie, body: { textConsent: true, name: 'Typed' } })
    await call('POST', '/api/portal/members/import', { cookie, body: { members: [{ name: 'Imported', phone: '801-555-0106', textConsent: true }] } })

    expect(await db.select().from(members).orderBy(members.name)).toMatchObject([
      { name: 'Agreed', organization: 'relief_society', mobile: '+18015550101' },
      { name: 'Blank', gender: null, organization: null, mobile: null },
      { name: 'Early', mobile: '+18015550103' },
      { name: 'Imported', mobile: '+18015550106' },
      { name: 'Old', mobile: '+18015550104' },
      { name: 'Typed', mobile: '+18015550105' },
    ])
    expect(await db.select().from(textSignups)).toEqual([])
    const listed = await json('GET /api/portal/members', { cookie })
    expect(listed.map((m) => m.agreed)).toEqual(Array(6).fill(false))
    expect(JSON.stringify(listed)).not.toContain('onsent')
  })

  it('goes with the phone, not the member', async () => {
    const { cookie } = await leader('clerk')
    await signUpPhones(['+18015550105'])
    const { id } = await json('POST /api/portal/members', { cookie, body: { name: 'Sam', phone: '(801) 555-0105' } })
    const agreed = async () => (await json('GET /api/portal/members', { cookie }))[0].agreed
    expect(await agreed()).toBe(true)
    await call('PUT', `/api/portal/members/${id}`, { cookie, body: { phone: '801-555-0106' } })
    expect(await agreed()).toBe(false)
    await call('PUT', `/api/portal/members/${id}`, { cookie, body: { phone: 'ask her roommate' } })
    expect((await one(id)).mobile).toBeNull()
    expect(await agreed()).toBe(false)
  })
})

it('says why someone can’t be texted', () => {
  const ready = { phone: '801-555-0109', mobile: '+18015550109', agreed: true, optedOut: false }
  expect(whyNoText(ready)).toBeNull()
  expect(whyNoText({ ...ready, agreed: false })).toBe('no_consent')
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
