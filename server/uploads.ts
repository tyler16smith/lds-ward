import { createReadStream } from 'node:fs'
import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { del, get, put } from '@vercel/blob'
import { sql } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { db, rowsOf } from './db.ts'
import { badRequest, unavailable } from './http.ts'

// Vercel rejects request bodies over 4.5 MB, so stay under it everywhere.
const MAX_BYTES = 4 * 1024 * 1024
const PREFIX = '/api/uploads/'
const uploadDir = () => process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads')

const contentTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

// Vercel sets one of these when a Blob store is connected to the project.
const hasBlobStore = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)

// Trust the file's contents, not the name or type the browser sent.
function imageExtension(buf: Buffer) {
  if (buf.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg'
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png'
  if (/^GIF8[79]a$/.test(buf.toString('latin1', 0, 6))) return 'gif'
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  return null
}

function safeName(name: string) {
  return /^[\w-]+\.(jpg|png|gif|webp)$/.exec(name)
}

export async function saveUpload(file: File) {
  if (file.size > MAX_BYTES) throw badRequest('That photo is too large. The limit is 4 MB.')
  const buf = Buffer.from(await file.arrayBuffer())
  const ext = imageExtension(buf)
  if (!ext) throw badRequest('Photos must be JPEG, PNG, GIF or WebP.')
  const name = `${nanoid(16)}.${ext}`

  if (hasBlobStore()) {
    await put(`uploads/${name}`, buf, { access: 'private', contentType: contentTypes[ext] })
  } else if (process.env.VERCEL) {
    throw unavailable('Photo uploads are not set up yet.')
  } else {
    await mkdir(uploadDir(), { recursive: true })
    await writeFile(path.join(uploadDir(), name), buf)
  }
  return `${PREFIX}${name}`
}

/** The ward whose directory or surveys use a photo. Null if none does. Gallery photos say theirs. */
export async function wardOfUpload(name: string) {
  const url = `${PREFIX}${name}`
  const result = await db.execute(sql`
    SELECT ward_id AS id FROM members WHERE photo_url = ${url}
    UNION ALL SELECT ward_id FROM survey_responses WHERE photo_url = ${url}
    LIMIT 1
  `)
  return rowsOf<{ id: number }>(result).at(0) ?? null
}

export async function readUpload(name: string) {
  const match = safeName(name)
  if (!match) return null
  const contentType = contentTypes[match[1]]

  if (hasBlobStore()) {
    const result = await get(`uploads/${name}`, { access: 'private' })
    return result?.stream ? { body: result.stream, contentType } : null
  }
  const file = path.join(uploadDir(), name)
  if (!(await stat(file).catch(() => null))) return null
  return { body: Readable.toWeb(createReadStream(file)) as ReadableStream, contentType }
}

/**
 * Deletes a photo's file once nothing refers to it. Call this after deleting the row.
 * The row is already gone, so a storage failure is logged instead of shown to the leader.
 */
export async function removeUnusedUpload(url: string | null) {
  if (!url?.startsWith(PREFIX)) return
  const name = url.slice(PREFIX.length)
  if (!safeName(name)) return
  try {
    const result = await db.execute(sql`
      SELECT 1 FROM photos WHERE url = ${url}
      UNION ALL SELECT 1 FROM members WHERE photo_url = ${url}
      UNION ALL SELECT 1 FROM survey_responses WHERE photo_url = ${url}
      LIMIT 1
    `)
    if (rowsOf(result).length > 0) return
    if (hasBlobStore()) await del(`uploads/${name}`)
    else await rm(path.join(uploadDir(), name), { force: true })
  } catch (err) {
    console.error('Could not delete an unused photo file', err)
  }
}
