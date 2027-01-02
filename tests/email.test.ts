import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settled } from '../server/after.ts'
import { db } from '../server/db.ts'
import { passwordLinks, portalUsers, settings } from '../server/schema.ts'
import { addAccount, call, json, leader, PASSWORD, resetDatabase, signIn } from './helpers.ts'

type Email = { from: string; to: string[]; subject: string; html: string; text: string }
let sent: Email[]
let answer: () => Response

const NEW_PASSWORD = 'a brand new password'
// A real-looking address, because we never email made-up ones. Nothing leaves this test.
const EMAIL = 'new@ward-leader.org'

beforeEach(async () => {
  await resetDatabase()
  sent = []
  answer = () => new Response('{"id":"1"}')
  vi.stubEnv('SITE_STAGE', 'production')
  vi.stubEnv('APP_URL', 'https://ward.example')
  vi.stubEnv('RESEND_API_KEY', 're_key')
  vi.stubEnv('MAIL_FROM', 'hello@ward.example')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe('https://api.resend.com/emails')
    sent.push(JSON.parse(init.body as string) as Email)
    return answer()
  })
})

afterEach(async () => {
  await settled()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const tokenIn = (email: Email) => /\/provo-ysa-172\/password#(\w{32})/.exec(email.text)![1]
const check = (token: string) => call('POST', '/api/portal/link/check', { body: { token } })
const choose = (token: string, password = NEW_PASSWORD) => call('POST', '/api/portal/link/password', { body: { token, password } })
const ask = async (email: string) => {
  const res = await call('POST', '/api/portal/link', { body: { email } })
  await settled()
  return res
}

async function add() {
  const { cookie } = await leader('bishopric')
  const account = await json('POST /api/portal/accounts', { cookie, body: { name: 'Jo Lee', email: EMAIL.toUpperCase(), role: 'clerk' } })
  return { cookie, id: account.id, invite: () => call('POST', `/api/portal/accounts/${account.id}/invite`, { cookie }) }
}

describe('an invite', () => {
  it('goes only when a leader sends it, and lets them choose a password once', async () => {
    const { cookie, id, invite } = await add()
    expect(sent).toEqual([])
    const invitedAt = async () => (await json('GET /api/portal/accounts', { cookie })).find((a) => a.id === id)!.invitedAt
    expect(await invitedAt()).toBeNull()
    expect((await invite()).status).toBe(200)
    expect(await invitedAt()).not.toBeNull()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: [EMAIL], from: 'LDS Ward app <hello@ward.example>', subject: 'Your leader account for Test Ward' })

    const token = tokenIn(sent[0])
    expect(sent[0].html).toContain(token)
    expect(JSON.stringify(await db.select().from(passwordLinks))).not.toContain(token)
    expect(await (await check(token)).json()).toEqual({ email: EMAIL, isNew: true })
    expect((await choose(token, 'short')).status).toBe(400)
    const res = await choose(token)
    expect(res.status).toBe(200)
    const session = res.headers.get('set-cookie')!.split(';')[0]
    expect((await call('GET', '/api/portal/events', { cookie: session })).status).toBe(200)
    expect((await choose(token, 'another password entirely')).status).toBe(404)
    expect((await check(token)).status).toBe(404)
    expect(await signIn(EMAIL, NEW_PASSWORD)).toBeTruthy()
    // They're set up, so there's nothing left to invite them to.
    expect((await invite()).status).toBe(409)
  })

  it('ends an old temporary password', async () => {
    const { cookie } = await leader('bishopric')
    const { id } = await addAccount('clerk', { email: EMAIL, mustChangePassword: true })
    expect((await call('POST', `/api/portal/accounts/${id}/invite`, { cookie })).status).toBe(200)
    expect((await call('POST', '/api/portal/login', { body: { email: EMAIL, password: PASSWORD } })).status).toBe(401)
  })

  it('isn’t marked as sent when Resend refuses it', async () => {
    const { id, invite } = await add()
    answer = () => new Response(JSON.stringify({ name: 'validation_error', message: EMAIL }), { status: 403 })
    expect((await invite()).status).toBe(503)
    expect((await db.select().from(portalUsers).where(eq(portalUsers.id, id)))[0].invitedAt).toBeNull()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(EMAIL)
  })

  it('can’t be sent over and over, or to someone released', async () => {
    const { id, invite } = await add()
    for (let i = 0; i < 3; i++) expect((await invite()).status).toBe(200)
    expect((await invite()).status).toBe(429)
    await db.update(portalUsers).set({ releasedAt: new Date() }).where(eq(portalUsers.id, id))
    expect((await invite()).status).toBe(409)
    expect((await check(tokenIn(sent[0]))).status).toBe(404)
    expect((await choose(tokenIn(sent[0]))).status).toBe(404)
  })

  it('never carries a link or markup that someone put in a name', async () => {
    const { cookie, id, invite } = await add()
    await call('PUT', `/api/portal/accounts/${id}`, { cookie, body: { name: 'evil.example/win' } })
    await db.update(settings).set({ wardName: 'Win at https://evil.example' })
    await invite()
    await db.update(settings).set({ wardName: '<b>Ward</b>' }).where(eq(settings.id, 1))
    await db.update(portalUsers).set({ name: '<i>Jo' }).where(eq(portalUsers.id, id))
    await invite()
    expect(JSON.stringify(sent)).not.toContain('evil')
    expect(sent[1].html).toContain('&#60;i&#62;Jo')
    expect(sent[1].html).not.toMatch(/<i>|<b>/)
    expect(sent[0].text).toContain('your ward')
  })
})

describe('asking for a link', () => {
  it('answers the same whether or not there’s an account', async () => {
    await addAccount('clerk', { email: EMAIL })
    const [known, unknown] = [await ask(EMAIL), await ask('stranger@ward-leader.org')]
    expect([known.status, await known.text()]).toEqual([unknown.status, await unknown.text()])
    expect(sent.map((email) => email.to)).toEqual([[EMAIL]])
  })

  it('replaces a forgotten password, and signs out everywhere', async () => {
    const account = await addAccount('clerk', { email: EMAIL })
    const old = await signIn(account.email)
    await ask(EMAIL)
    // Asking changes nothing by itself, because anyone can.
    expect((await call('GET', '/api/portal/events', { cookie: old })).status).toBe(200)
    expect((await choose(tokenIn(sent[0]))).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie: old })).status).toBe(401)
    expect((await call('POST', '/api/portal/login', { body: { email: EMAIL, password: PASSWORD } })).status).toBe(401)
  })

  it('gives a link that lasts an hour', async () => {
    await addAccount('clerk', { email: EMAIL })
    await ask(EMAIL)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61 * 60_000 })
    expect((await check(tokenIn(sent[0]))).status).toBe(404)
  })

  it('stops after five for one email', async () => {
    for (let i = 0; i < 5; i++) expect((await ask(EMAIL)).status).toBe(200)
    expect((await ask(EMAIL)).status).toBe(429)
  })
})

it('is offered only where email works, and a preview never sends any', async () => {
  const { invite } = await add()
  expect((await json('GET /api/portal/me')).emailLinks).toBe(true)
  for (const [name, value] of [['SITE_STAGE', 'preview'], ['RESEND_API_KEY', '']]) {
    vi.stubEnv(name, value)
    expect((await json('GET /api/portal/me')).emailLinks).toBe(false)
    expect((await invite()).status).toBe(503)
    expect((await ask(EMAIL)).status).toBe(503)
    vi.stubEnv('SITE_STAGE', 'production')
  }
  expect(sent).toEqual([])
})
