import { readFileSync } from 'node:fs'
import { Hono } from 'hono'
import { afterEach, expect, it, vi } from 'vitest'
import { requireStage, runOn, secureCookies, stage } from '../server/host.ts'
import { clientAddress } from '../server/rate-limit.ts'
import { isBookingLink, pageFor, REDIRECTS, redirectFrom, SECURITY_HEADERS } from '../shared/hosting.ts'

afterEach(() => vi.unstubAllEnvs())

const at = (path: string) => redirectFrom(new URL(path, 'https://example.org'))

it('sends old addresses to the first ward, with what follows the ?', () => {
  expect(at('/calendar?x=1')).toBe('/provo-ysa-172/calendar?x=1')
  expect(at('/b/tok$&en')).toBe('/provo-ysa-172/b/tok$&en')
  expect(at('/portal/members')).toBe('/provo-ysa-172/portal/members')
  for (const path of ['/', '/start', '/demo', '/provo-ysa-172/calendar', '/calendar/2']) expect(at(path)).toBeNull()
})

it('gives each page the right link preview, and hides booking links from other sites', () => {
  for (const path of ['/', '/start', '/demo', '/texts', '/ended']) expect(pageFor(path)).toBe('/index.html')
  for (const path of ['/provo-ysa-172', '/provo-ysa-172/b/abc', '/nowhere']) expect(pageFor(path)).toBe('/ward.html')
  expect(['/b/abc', '/provo-ysa-172/b/abc', '/provo-ysa-172/birthdays'].map(isBookingLink)).toEqual([true, true, false])
})

// Remove with vercel.json, once the site has moved.
it('has the same redirects and headers on both hosts', () => {
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'))
  expect(REDIRECTS).toEqual(vercel.redirects.map(({ source, destination }: (typeof REDIRECTS)[0]) => ({ source, destination })))
  expect(SECURITY_HEADERS).toEqual(
    Object.fromEntries(vercel.headers[0].headers.map(({ key, value }: { key: string; value: string }) => [key, value])),
  )
})

it('runs the daily jobs from one host at a time, and never from the test copy', () => {
  const { env } = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''))
  const vercel = (JSON.parse(readFileSync('vercel.json', 'utf8')).crons ?? []).map((job: { schedule: string }) => job.schedule)
  const cloudflare: string[] = env.production.triggers.crons
  expect([...vercel, ...cloudflare].sort()).toEqual(['0 12 * * *', '0 18 * * *'])
  expect(vercel.length === 0 || cloudflare.length === 0).toBe(true)
  expect(env.preview.triggers).toBeUndefined()
  expect(env.preview.r2_buckets[0].bucket_name).not.toBe(env.production.r2_buckets[0].bucket_name)
})

it('a Worker refuses to start without knowing which site it is', () => {
  vi.stubEnv('SITE_STAGE', '')
  expect(requireStage).toThrow('SITE_STAGE')
  vi.stubEnv('SITE_STAGE', 'prod')
  expect(requireStage).toThrow('SITE_STAGE')
  vi.stubEnv('SITE_STAGE', 'preview')
  expect(requireStage).not.toThrow()
})

it('anything on the internet uses secure cookies, and only the real site is production', () => {
  expect([stage(), secureCookies()]).toEqual(['local', false])
  vi.stubEnv('VERCEL', '1')
  expect([stage(), secureCookies()]).toEqual(['preview', true])
  vi.stubEnv('VERCEL_ENV', 'production')
  expect([stage(), secureCookies()]).toEqual(['production', true])
  vi.stubEnv('SITE_STAGE', 'preview')
  expect([stage(), secureCookies()]).toEqual(['preview', true])
})

it('counts visitors by the address the host gives, never one they made up', async () => {
  const app = new Hono().get('/', (c) => c.text(clientAddress(c)))
  const ask = async () =>
    (await app.request('/', { headers: { 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2', 'cf-connecting-ip': '3.3.3.3' } })).text()
  expect(await ask()).toBe('local')
  vi.stubEnv('VERCEL', '1')
  expect(await ask()).toBe('1.1.1.1')
  runOn({ addressHeader: 'cf-connecting-ip', keepAlive: () => {}, photos: null })
  expect(await ask()).toBe('3.3.3.3')
})
