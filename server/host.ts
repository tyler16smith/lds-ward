import { waitUntil } from '@vercel/functions'
import { del, get, put } from '@vercel/blob'

/**
 * Where the site is running, and what that place does for us. Everything that depends on the host is here.
 * The Worker calls runOn() as it starts. Until the site has moved, Vercel is the other real host.
 */
export type Stage = 'production' | 'preview' | 'local'

export type Photos = {
  put: (name: string, file: Buffer, contentType: string) => Promise<unknown>
  get: (name: string) => Promise<ReadableStream | null>
  delete: (name: string) => Promise<unknown>
}

type Host = {
  /** The header the host itself sets to the visitor's address. Anyone could make up any other. */
  addressHeader: string | null
  /** Keeps the server alive for work that finishes after the answer is sent. */
  keepAlive: (work: Promise<unknown>) => void
  /** Null saves photos in a folder, which only works on your own computer. */
  photos: Photos | null
}

const blob = (name: string) => `uploads/${name}`

const vercelPhotos: Photos = {
  put: (name, file, contentType) => put(blob(name), file, { access: 'private', contentType }),
  get: async (name) => (await get(blob(name), { access: 'private' }))?.stream ?? null,
  delete: (name) => del(blob(name)),
}

let worker: Host | null = null

/** Only the Worker's own entry calls this. */
export function runOn(host: Host) {
  worker = host
}

export function host(): Host {
  if (worker) return worker
  return {
    addressHeader: process.env.VERCEL ? 'x-real-ip' : null,
    keepAlive: waitUntil,
    // Vercel sets one of these when a Blob store is connected to the project.
    photos: process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID ? vercelPhotos : null,
  }
}

const STAGES: readonly string[] = ['production', 'preview', 'local'] satisfies Stage[]

/** SITE_STAGE, checked. A Worker without it doesn't start, because guessing "local" would turn protections off. */
export function requireStage() {
  if (!STAGES.includes(process.env.SITE_STAGE ?? '')) throw new Error('SITE_STAGE must be production, preview or local.')
}

/** production is the real site. A preview is on the internet, but never texts anyone or changes a real calendar. */
export function stage(): Stage {
  const named = process.env.SITE_STAGE || process.env.VERCEL_ENV
  if (named === 'production' || named === 'preview') return named
  return process.env.VERCEL === '1' ? 'preview' : 'local'
}

/** Whether cookies are only sent over https. */
export const secureCookies = () => stage() !== 'local' || process.env.NODE_ENV === 'production'

/** The site's address, with no slash at the end. Never taken from a request, which could make it up. */
export function appUrl() {
  const url = process.env.APP_URL?.trim().replace(/\/+$/, '') || null
  return url ?? (stage() === 'production' ? null : 'http://localhost:5173')
}
