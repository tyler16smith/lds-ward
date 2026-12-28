import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db.ts'
import { portalUsers, sessions } from '../server/schema.ts'
import { addAccount, call, leader, PASSWORD, resetDatabase, signIn } from './helpers.ts'

beforeEach(resetDatabase)

const NEW_PASSWORD = 'a brand new password'

describe('accounts', () => {
  it('never returns password hashes', async () => {
    const { cookie } = await leader('bishopric')
    const list = await (await call('GET', '/api/portal/accounts', { cookie })).text()
    const me = await (await call('GET', '/api/portal/me', { cookie })).text()
    expect(list + me).not.toContain('$2')
    expect(list).toContain('bishopric@example.com')
  })

  it('stops guessing after ten wrong passwords', async () => {
    await addAccount('clerk')
    const attempt = (password: string) =>
      call('POST', '/api/portal/login', { body: { email: 'clerk@example.com', password } })
    for (let i = 0; i < 10; i++) expect((await attempt('wrong')).status).toBe(401)
    expect((await attempt(PASSWORD)).status).toBe(429)
  })

  it('makes a new account choose its own password, and signs out other devices', async () => {
    const { cookie } = await leader('bishopric')
    const body = { name: 'New', email: 'New@Example.com', role: 'clerk', password: 'temporary password' }
    expect((await call('POST', '/api/portal/accounts', { cookie, body })).status).toBe(200)
    expect((await call('POST', '/api/portal/accounts', { cookie, body })).status).toBe(409)

    const first = await signIn('new@example.com', 'temporary password')
    const second = await signIn('new@example.com', 'temporary password')
    expect((await call('GET', '/api/portal/events', { cookie: first })).status).toBe(403)
    const change = { currentPassword: 'temporary password', newPassword: NEW_PASSWORD }
    expect((await call('POST', '/api/portal/password', { cookie: first, body: change })).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie: first })).status).toBe(200)
    expect((await call('GET', '/api/portal/events', { cookie: second })).status).toBe(401)
  })

  it('needs the current password and a long enough new one', async () => {
    const { cookie } = await leader('clerk')
    const change = (currentPassword: string, newPassword: string) =>
      call('POST', '/api/portal/password', { cookie, body: { currentPassword, newPassword } })
    expect((await change('wrong', NEW_PASSWORD)).status).toBe(400)
    expect((await change(PASSWORD, 'short')).status).toBe(400)
    expect((await change(PASSWORD, PASSWORD)).status).toBe(400)
  })

  it('does not let leaders lock themselves out', async () => {
    const { account, cookie } = await leader('bishopric')
    const path = `/api/portal/accounts/${account.id}`
    expect((await call('PUT', path, { cookie, body: { role: 'clerk' } })).status).toBe(400)
    expect((await call('DELETE', path, { cookie })).status).toBe(400)
  })

  it('ends a removed or reset account’s sessions at once', async () => {
    const boss = await leader('bishopric')
    const clerk = await leader('clerk')
    const path = `/api/portal/accounts/${clerk.account.id}`
    await call('PUT', path, { cookie: boss.cookie, body: { password: NEW_PASSWORD } })
    expect((await call('GET', '/api/portal/events', { cookie: clerk.cookie })).status).toBe(401)
    expect((await call('DELETE', path, { cookie: boss.cookie })).status).toBe(200)
    expect(await db.select().from(portalUsers)).toHaveLength(1)
  })

  it('ignores expired sessions', async () => {
    const { cookie } = await leader('clerk')
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) })
    expect((await call('GET', '/api/portal/events', { cookie })).status).toBe(401)
  })
})
