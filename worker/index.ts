import { waitUntil } from 'cloudflare:workers'
import { app } from '../server/app.ts'
import { dailyJob } from '../server/daily.ts'
import { appUrl, requireStage, runOn, stage } from '../server/host.ts'
import { sendWaiting } from '../server/queue.ts'
import { sendRepeats } from '../server/repeats.ts'
import { isBookingLink, mainAddress, pageFor, redirectFrom, SECURITY_HEADERS } from '../shared/hosting.ts'

/** What wrangler.jsonc connects. Settings and secrets are in process.env, as everywhere else. */
type Env = {
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  PHOTOS?: {
    put: (key: string, file: Buffer, options: { httpMetadata: { contentType: string } }) => Promise<unknown>
    get: (key: string) => Promise<{ body: ReadableStream } | null>
    delete: (key: string) => Promise<void>
  }
}

function start({ PHOTOS }: Env) {
  requireStage()
  runOn({
    addressHeader: 'cf-connecting-ip',
    keepAlive: waitUntil,
    photos: PHOTOS
      ? {
          put: (name, file, contentType) => PHOTOS.put(`uploads/${name}`, file, { httpMetadata: { contentType } }),
          get: async (name) => (await PHOTOS.get(`uploads/${name}`))?.body ?? null,
          delete: (name) => PHOTOS.delete(`uploads/${name}`),
        }
      : null,
  })
}

/** A page or a file, never the API. */
async function site(request: Request, url: URL, { ASSETS }: Env) {
  const { pathname } = url
  const to = redirectFrom(url)
  if (to) return new Response(null, { status: 307, headers: { Location: to } })
  const file = pathname === '/' ? null : await ASSETS.fetch(request)
  // A file from an older deploy is really gone. A page in its place would look like broken code.
  if (file && (file.status !== 404 || pathname.startsWith('/assets/'))) return file
  return ASSETS.fetch(new Request(new URL(pageFor(pathname), url), request))
}

/** Each job in `crons` in wrangler.jsonc. The times are UTC. */
const JOBS: Record<string, () => Promise<object>> = {
  '0 12 * * *': dailyJob,
  '0 18 * * *': sendRepeats,
  '*/10 * * * *': sendWaiting,
}

export default {
  async fetch(request: Request, env: Env) {
    start(env)
    const url = new URL(request.url)
    const main = stage() === 'production' ? mainAddress(url, appUrl()) : null
    if (main) return new Response(null, { status: 308, headers: { Location: main } })
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/s/')
    const answer = isApi ? await app.fetch(request) : await site(request, url, env)
    // Answers from files can't be changed, so this is a copy.
    const res = new Response(answer.body, answer)
    // An answer that says less about where someone came from keeps its own.
    const referrer = res.headers.get('Referrer-Policy')
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.headers.set(name, value)
    if (referrer) res.headers.set('Referrer-Policy', referrer)
    // For two years, browsers only use https here.
    if (url.protocol === 'https:') res.headers.set('Strict-Transport-Security', 'max-age=63072000')
    if (isBookingLink(url.pathname)) res.headers.set('Referrer-Policy', 'no-referrer')
    return res
  },

  async scheduled({ cron }: { cron: string }, env: Env) {
    start(env)
    const job = JOBS[cron]
    if (!job) throw new Error(`No job for ${cron}`)
    const done = await job()
    console.log(cron, JSON.stringify(done))
    // So Cloudflare shows the run as failed.
    const { failed, unfinished } = done as { failed?: string[] | number; unfinished?: number }
    if ((Array.isArray(failed) ? failed.length : (failed ?? 0)) + (unfinished ?? 0) > 0) throw new Error(`The job for ${cron} didn’t finish.`)
  },
}
