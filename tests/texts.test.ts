import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dailyJob } from '../server/daily.ts'
import { db } from '../server/db.ts'
import { appointments, members, phoneCodes, phoneSessions, settings, textConsents, textHeld, textMessages, textQuestions, textSignups, textStops, textThreads, wards } from '../server/schema.ts'
import { asksToStop, NUMBER_GROUPS, textConsent, type NumberGroup } from '../shared/texting.ts'
import { FIRST_WARD } from '../shared/wards.ts'
import { bird, NUMBERS, SITE, startBird, textIn } from './bird.ts'
import { addAccount, call, json, leader, resetDatabase, signIn, signUpPhones } from './helpers.ts'

const SAM = '+18015550100'
const SAM_TYPED = '801-555-0100'
const ORCHARD = 'orchard-7th'

beforeEach(async () => {
  await resetDatabase()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await startBird()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

/** A second ward, with id 2. */
async function addOrchard(extra: Partial<typeof wards.$inferInsert> = {}) {
  await db.insert(wards).values({ slug: ORCHARD, texting: true, smsName: 'Orchard 7th', ...extra })
  await db.insert(settings).values({
    id: 2, wardName: 'Orchard 7th Ward', shortName: 'Orchard', city: 'Orem', stakeName: 'Stake', tagline: 'Hi', sacramentTime: '9:00 AM',
    secondHourTime: '10:00 AM', address: 'There', mapsQuery: 'There', welcomeLetter: 'Hi',
  })
}

/** Enters a phone and the code it got, like someone on the texts page. Returns that browser's cookie. */
async function enterPhone(phone = SAM_TYPED, ward = FIRST_WARD) {
  await json('POST /api/texts/code', { ward, body: { phone } })
  const code = /^\d{6}/.exec(bird.sent.at(-1)!.text)![0]
  const res = await call('POST', '/api/texts/verify', { ward, body: { phone, code } })
  expect(res.status).toBe(200)
  return res.headers.get('set-cookie')!.split(';')[0]
}
const agree = (cookie: string, ward = FIRST_WARD, extra: object = {}) =>
  call('POST', '/api/texts/agree', { cookie, ward, body: { agreed: true, adult: true, ...extra } })

const heard = async () => (await db.select().from(textMessages).orderBy(textMessages.id)).filter((t) => t.direction === 'in').map((t) => [t.wardId, t.body])
const stops = async () => (await db.select().from(textStops)).filter((s) => s.stopped).map((s) => s.group).sort()

describe('signing up', () => {
  it('goes from a phone, to a code, to agreeing, to choosing, to leaving', async () => {
    const page = (cookie: string) => json('GET /api/texts', { cookie })
    expect(await json('GET /api/texts')).toEqual({ mode: 'on', me: null })
    const cookie = await enterPhone()
    expect(bird.sent).toMatchObject([{ from: NUMBERS.ward, to: SAM, text: expect.stringMatching(/^\d{6} is your LDS Ward app code/) }])
    expect((await page(cookie)).me).toMatchObject({ phone: '(801) 555-0100', signedUp: false, otherWards: [], stopped: [] })
    // Showing the phone is theirs isn't agreeing.
    expect(await db.select().from(textSignups)).toEqual([])

    expect((await agree(cookie)).status).toBe(200)
    expect((await page(cookie)).me).toMatchObject({ signedUp: true, contacts: true })
    expect(await db.select().from(textConsents)).toMatchObject([
      { wardId: 1, mobile: SAM, source: 'texts_page', wording: textConsent('Test Ward'), adult: true, choices: { offGroups: [], offCategories: [], moved: false } },
    ])
    expect(bird.sent[1]).toMatchObject({ from: NUMBERS.ward, text: expect.stringContaining(`${SITE}/${FIRST_WARD}/texts`) })
    for (const part of ['LDS Ward app', 'Test', 'Executive Secretary', 'Elders Quorum', 'Relief Society', 'frequency', 'rates', 'HELP', 'STOP']) expect(bird.sent[1].text).toContain(part)
    // Agreeing again is saved, but isn't another welcome.
    await agree(cookie)
    expect(await db.select().from(textConsents)).toHaveLength(2)
    expect(bird.sent).toHaveLength(2)

    await json('PUT /api/texts', { cookie, body: { offGroups: ['ward', 'ward'], offCategories: ['ministering'] } })
    expect((await page(cookie)).me).toMatchObject({ offGroups: ['ward'], offCategories: ['ministering'] })
    await json('POST /api/texts/leave', { cookie })
    expect((await page(cookie)).me).toMatchObject({ signedUp: false })
    expect((await call('PUT', '/api/texts', { cookie, body: { offGroups: [], offCategories: [] } })).status).toBe(404)

    await json('POST /api/texts/signout', { cookie })
    expect((await page(cookie)).me).toBeNull()
  })

  it('needs both boxes and a phone they showed is theirs', async () => {
    const cookie = await enterPhone()
    for (const body of [{}, { agreed: true }, { adult: true }, { agreed: false, adult: true }]) {
      expect((await call('POST', '/api/texts/agree', { cookie, body })).status, JSON.stringify(body)).toBe(400)
    }
    for (const [method, path, body] of [['POST', 'agree', { agreed: true, adult: true }], ['POST', 'stop'], ['POST', 'leave'], ['PUT', '', { offGroups: [], offCategories: [] }]] as const) {
      const res = await call(method, `/api/texts${path && `/${path}`}`, { cookie: 'phone_session=made-up', body })
      expect(res.status, path).toBe(401)
    }
    expect(await db.select().from(textSignups)).toEqual([])
  })

  it('gives a code few tries, one use and ten minutes, and keeps neither it nor the cookie', async () => {
    const send = () => json('POST /api/texts/code', { body: { phone: SAM_TYPED } })
    const enter = async (code: string) => (await call('POST', '/api/texts/verify', { body: { phone: SAM_TYPED, code } })).status
    const last = () => /^\d{6}/.exec(bird.sent.at(-1)!.text)![0]
    // Real codes are never in the answer.
    expect(await send()).toEqual({ code: null })
    const code = last()
    const wrong = code === '000000' ? '000001' : '000000'
    expect(JSON.stringify(await db.select().from(phoneCodes))).not.toContain(code)
    for (let i = 0; i < 5; i++) expect(await enter(wrong)).toBe(400)
    expect(await enter(code)).toBe(400)

    await send()
    expect(await enter(last())).toBe(200)
    expect(await enter(last())).toBe(400)

    await send()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60_000 })
    expect(await enter(last())).toBe(400)
    // Three codes in half an hour is all one phone gets, whoever asks.
    expect((await call('POST', '/api/texts/code', { body: { phone: SAM_TYPED } })).status).toBe(429)
    expect(bird.sent).toHaveLength(3)
    const [session] = await db.select().from(phoneSessions)
    expect(session.idHash).toHaveLength(43)
  })

  it('texts no code to someone who replied STOP, and doesn’t say so', async () => {
    await textIn(SAM, 'STOP', { to: 'ward' })
    const [stopped, other] = [await call('POST', '/api/texts/code', { body: { phone: SAM_TYPED } }), await call('POST', '/api/texts/code', { body: { phone: '801-555-0111' } })]
    expect([stopped.status, await stopped.text()]).toEqual([other.status, await other.text()])
    expect(bird.sent.map((s) => s.to)).toEqual(['+18015550111'])
  })

  it('sets reminders for what they booked before', async () => {
    const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    const book = (phone: string) => ({ wardId: 1, leaderName: 'Bishop Lee', startsAt: soon, endsAt: new Date(soon.getTime() + 1_800_000), name: 'Sam', phone, textsOk: true })
    await db.insert(appointments).values([book('(801) 555-0100'), book('801-555-0111')])
    await agree(await enterPhone())
    const waiting = (await db.select().from(textMessages)).filter((t) => t.status === 'waiting')
    expect(waiting.map((t) => t.appointmentId)).toEqual([1, 1])
  })

  it('isn’t there for a ward that isn’t approved', async () => {
    await addOrchard({ texting: false, smsName: null })
    const cookie = await enterPhone()
    expect((await call('POST', '/api/texts/code', { ward: ORCHARD, body: { phone: SAM_TYPED } })).status).toBe(503)
    expect((await agree(cookie, ORCHARD)).status).toBe(503)
    expect((await call('GET', '/api/contacts.vcf', { ward: ORCHARD })).status).toBe(404)
    expect(await db.select().from(textSignups)).toEqual([])
  })

  it('gives a contact for each number', async () => {
    const res = await call('GET', '/api/contacts.vcf')
    expect(res.headers.get('content-type')).toContain('text/vcard')
    const cards = await res.text()
    expect(cards.match(/FN:.*/g)?.map((line) => line.trim())).toEqual(['FN:Test Executive Secretary', 'FN:Test Elders Quorum', 'FN:Test Relief Society', 'FN:Test Ward'])
    for (const number of Object.values(NUMBERS)) expect(cards).toContain(`TEL;TYPE=CELL:${number}`)
  })
})

describe('turning texts off', () => {
  async function elders() {
    await db.insert(members).values({ wardId: 1, name: 'Sam', phone: SAM_TYPED, mobile: SAM, organization: 'elders_quorum' })
    const { cookie } = await leader('elders_quorum')
    const send = async (category = 'activities') => {
      const { id } = await json('POST /api/portal/outreach', { cookie, body: { requestKey: crypto.randomUUID(), audience: 'x', body: 'Hi', category, typeId: null, memberIds: [1] } as never })
      await call('POST', `/api/portal/outreach/${id}/continue`, { cookie })
    }
    return { cookie, send }
  }

  it('by category or number stops lists, while a text they sent can still be answered', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-06T19:00:00Z') })
    const { cookie, send } = await elders()
    const theirs = async (off: Partial<typeof textSignups.$inferInsert>) => db.update(textSignups).set({ offGroups: [], offCategories: [], ...off })
    await signUpPhones([SAM])
    await theirs({ offCategories: ['activities'] })
    await send()
    expect(bird.sent).toEqual([])
    await theirs({ offGroups: ['elders_quorum'] })
    await send('service')
    expect(bird.sent).toEqual([])
    await textIn(SAM, 'When is it?', { to: 'elders_quorum' })
    const [thread] = await db.select().from(textThreads)
    expect((await call('POST', `/api/portal/messages/${thread.id}`, { cookie, body: { body: 'At 7' } })).status).toBe(200)
    expect(bird.sent).toHaveLength(1)
  })

  it('all at once blocks the four numbers for every ward, and only START brings one back', async () => {
    await addOrchard()
    const cookie = await enterPhone()
    await agree(cookie)
    await json('POST /api/texts/stop', { cookie })
    expect(await stops()).toEqual([...NUMBER_GROUPS].sort())
    // Agreeing somewhere else doesn't undo it.
    await agree(cookie, ORCHARD)
    expect(bird.sent).toHaveLength(2)
    await textIn(SAM, 'START', { to: 'elders_quorum' })
    expect(await stops()).toEqual(['executive_secretary', 'relief_society', 'ward'])
    expect((await json('GET /api/texts', { cookie })).me!.stopped).toEqual(
      ['executive_secretary', 'relief_society', 'ward'].map((group) => ({ group, number: expect.stringContaining('(801) 555-900') })),
    )
  })

  it('in their own words stops that number, once we’ve said so', async () => {
    await signUpPhones([SAM])
    await textIn(SAM, 'please stop texting me', { to: 'relief_society' })
    expect(bird.sent).toMatchObject([{ from: NUMBERS.relief_society, to: SAM, text: expect.stringContaining("You won't get more texts from this number") }])
    expect(await stops()).toEqual(['relief_society'])
    await textIn(SAM, 'stop texting me', { to: 'relief_society' })
    expect(bird.sent).toHaveLength(1)
  })

  it('knows a request from a sentence that only sounds like one', () => {
    for (const yes of ['Please stop texting me', "don't text me anymore", 'STOP SENDING ME THESE!!', 'take me off this list', 'unsubscribe me', 'No more texts please']) expect(asksToStop(yes), yes).toBe(true)
    for (const no of ['Stop by at 7', "Don't text me before 9", 'Can we stop the potluck?', 'I can’t stop thinking about it', 'Please stop texting me about the chairs, I have them', 'no']) expect(asksToStop(no), no).toBe(false)
  })

  it('isn’t what SETTINGS does', async () => {
    await signUpPhones([SAM])
    await textIn(SAM, 'settings', { to: 'ward' })
    expect(bird.sent).toMatchObject([{ from: NUMBERS.ward, text: `Choose which ward texts you get: ${SITE}/${FIRST_WARD}/texts` }])
    expect(await stops()).toEqual([])
    expect(await heard()).toEqual([])
    await signUpPhones(['+18015550111'])
    await addOrchard()
    await db.insert(textSignups).values({ wardId: 2, mobile: '+18015550111', agreedAt: new Date() })
    await textIn('+18015550111', 'Settings.', { to: 'ward' })
    expect(bird.sent.at(-1)!.text).toBe(`Choose which ward texts you get: ${SITE}/texts`)
  })
})

describe('which ward a text is for', () => {
  it('is the one they signed up in, when two wards share the number', async () => {
    await addOrchard()
    await signUpPhones([SAM])
    await db.insert(textSignups).values({ wardId: 2, mobile: '+18015550111', agreedAt: new Date() })
    await Promise.all([textIn(SAM, 'From Sam', { to: 'elders_quorum' }), textIn('+18015550111', 'From Ann', { to: 'elders_quorum' })])
    expect((await heard()).sort()).toEqual([[1, 'From Sam'], [2, 'From Ann']])
    expect(bird.sent).toEqual([])
  })

  it('never follows a member list, a number a leader typed, or a ward that isn’t approved', async () => {
    await addOrchard()
    const { cookie } = await leader('clerk')
    await json('POST /api/portal/members/import', { cookie, body: { members: [{ name: 'Sam', phone: SAM_TYPED }] } })
    await json('POST /api/portal/members', { cookie, body: { name: 'Sam Two', phone: SAM_TYPED } })
    await textIn(SAM, 'Hello?')
    expect(await heard()).toEqual([])
    await db.insert(textSignups).values({ wardId: 2, mobile: SAM, agreedAt: new Date() })
    await textIn(SAM, 'Hello again')
    expect(await heard()).toEqual([[2, 'Hello again']])
    await db.update(wards).set({ texting: false }).where(eq(wards.id, 2))
    await textIn(SAM, 'Anyone?')
    expect(await heard()).toHaveLength(1)
  })

  it('tells a stranger where to sign up, once, and nothing about any ward', async () => {
    const id = 'one-event'
    await textIn(SAM, 'Is this the 7th ward?', { eventId: id })
    await textIn(SAM, 'Is this the 7th ward?', { eventId: id })
    await textIn(SAM, 'Hello?')
    expect(bird.sent).toHaveLength(1)
    expect(bird.sent[0].text).toContain(`${SITE}/texts`)
    expect(bird.sent[0].text).not.toMatch(/Test/)
    expect(await db.select().from(textMessages)).toEqual([])
    expect(await db.select().from(textThreads)).toEqual([])
  })

  describe('for someone in two', () => {
    beforeEach(async () => {
      await addOrchard()
      await signUpPhones([SAM])
      await db.insert(textSignups).values({ wardId: 2, mobile: SAM, agreedAt: new Date() })
    })
    const to = { to: 'relief_society' as NumberGroup }

    it('is asked, kept until they answer, and remembered for a day', async () => {
      await textIn(SAM, 'I can bring rolls', to)
      await textIn(SAM, 'And salad', to)
      expect(await heard()).toEqual([])
      expect(bird.sent[0].text).toBe('Which ward is this for? Reply with a number. 1: Test, 2: Orchard 7th')
      await textIn(SAM, '2', { ...to, id: 'sms_answer', eventId: 'answer' })
      expect(await heard()).toEqual([[2, 'I can bring rolls'], [2, 'And salad']])
      expect(bird.sent.at(-1)!.text).toBe('Sent to Orchard 7th. Your texts to this number go there for the next 24 hours.')
      expect(await db.select().from(textHeld)).toEqual([])
      // Bird sends the answer again. It isn't a message.
      const before = bird.sent.length
      await textIn(SAM, '2', { ...to, id: 'sms_answer', eventId: 'answer' })
      expect(await heard()).toHaveLength(2)
      expect(bird.sent).toHaveLength(before)

      await textIn(SAM, 'What time?', to)
      expect((await heard()).at(-1)).toEqual([2, 'What time?'])
      // Another number is another conversation.
      await textIn(SAM, 'Hi', { to: 'ward' })
      expect(await heard()).toHaveLength(3)

      await db.update(textQuestions).set({ at: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      await textIn(SAM, 'Next week too?', to)
      expect(await heard()).toHaveLength(3)
      expect(bird.sent.at(-1)!.text).toContain('Which ward')
    })

    it('is never guessed from an answer we didn’t offer', async () => {
      await textIn(SAM, 'I can help', to)
      for (const answer of ['3', 'the second one', '0']) await textIn(SAM, answer, to)
      expect(await heard()).toEqual([])
      await textIn(SAM, '1', to)
      expect((await heard()).map(([ward]) => ward)).toEqual([1, 1, 1, 1])
    })

    it('is thrown away after a day without an answer', async () => {
      await textIn(SAM, 'I can help', to)
      await dailyJob()
      expect(await db.select().from(textHeld)).toHaveLength(1)
      await db.update(textHeld).set({ at: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      await dailyJob()
      expect(await db.select().from(textHeld)).toEqual([])
    })
  })

  it('changes when they move, and what they said before stays', async () => {
    await addOrchard()
    const cookie = await enterPhone()
    await agree(cookie)
    await textIn(SAM, 'Before')
    expect((await json('GET /api/texts', { cookie, ward: ORCHARD })).me).toMatchObject({ signedUp: false, otherWards: ['Test'] })
    await textIn(SAM, 'STOP', { to: 'elders_quorum' })
    expect((await agree(cookie, ORCHARD, { moved: true })).status).toBe(200)
    await textIn(SAM, 'After')
    expect(await heard()).toContainEqual([1, 'Before'])
    expect(await heard()).toContainEqual([2, 'After'])
    expect(await heard()).not.toContainEqual([1, 'After'])
    expect(await stops()).toEqual(['elders_quorum'])
    // The old ward can read what it had, and can't write.
    const { cookie: old } = await leader('bishopric')
    expect((await call('POST', '/api/portal/messages/1', { cookie: old, body: { body: 'Hi' } })).status).toBe(409)
  })
})

describe('letting a ward text', () => {
  it('takes a name its leaders ask for and the site’s owner approves', async () => {
    await addOrchard({ texting: false, smsName: null })
    await addAccount('bishopric', { wardId: 2, email: 'orchard@example.com' })
    const bishop = await signIn('orchard@example.com')
    const at2 = { ward: ORCHARD, cookie: bishop }
    expect((await call('POST', '/api/portal/texting', { ...at2, body: { smsName: 'A name that is far too long' } })).status).toBe(400)
    await json('POST /api/portal/texting', { ...at2, body: { smsName: 'Orchard 7th' } })
    expect(await json('GET /api/portal/texting', at2)).toEqual({ texting: false, smsName: null, wanted: 'Orchard 7th' })
    // Asking isn't getting.
    expect((await json('GET /api/texts', { ward: ORCHARD })).mode).toBe('off')
    expect((await call('GET', '/api/portal/text-wards', at2)).status).toBe(403)
    expect((await call('PUT', '/api/portal/text-wards/2', { ...at2, body: { texting: true, smsName: 'Orchard 7th' } })).status).toBe(403)

    await addAccount('site_owner', { email: 'owner@example.com' })
    const owner = await signIn('owner@example.com')
    const approve = (body: object) => call('PUT', '/api/portal/text-wards/2', { cookie: owner, body })
    expect(await json('GET /api/portal/text-wards', { cookie: owner })).toContainEqual(expect.objectContaining({ id: 2, wanted: 'Orchard 7th', texting: false, people: 0 }))
    expect((await approve({ texting: true, smsName: 'test' })).status).toBe(409)
    expect((await approve({ texting: true, smsName: 'Orchard 7th' })).status).toBe(200)
    expect(await json('GET /api/portal/texting', at2)).toEqual({ texting: true, smsName: 'Orchard 7th', wanted: null })
    expect((await json('GET /api/texts', { ward: ORCHARD })).mode).toBe('on')
  })
})
