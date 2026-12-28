import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import type { z } from 'zod'

const fail = (status: 400 | 401 | 403 | 404 | 409 | 429 | 503) => (message: string) =>
  new HTTPException(status, { message })

export const badRequest = fail(400)
export const unauthorized = fail(401)
export const forbidden = fail(403)
export const notFound = fail(404)
export const conflict = fail(409)
export const tooMany = fail(429)
export const unavailable = fail(503)

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw badRequest(result.error.issues[0]?.message ?? 'Check the form and try again.')
  }
  return result.data
}

export async function readJson<T extends z.ZodType>(c: Context, schema: T) {
  const body: unknown = await c.req.json().catch(() => {
    throw badRequest('The request was not valid JSON.')
  })
  return parse(schema, body)
}

export async function readForm(c: Context) {
  return c.req.formData().catch(() => {
    throw badRequest('The form could not be read.')
  })
}

export function idParam(c: Context) {
  const value = Number(c.req.param('id'))
  if (!Number.isInteger(value) || value < 1 || value > 2147483647) throw badRequest('Invalid id.')
  return value
}

/** The single row a write touched. Fails with "not found" if there wasn't one. */
export function only<T>(rows: T[], message = 'That no longer exists.'): T {
  if (rows.length === 0) throw notFound(message)
  return rows[0]
}

/** Stops an update that would change nothing, which the database rejects. */
export function changes<T extends object>(values: T): T {
  if (Object.values(values).every((value) => value === undefined)) throw badRequest('Nothing to update.')
  return values
}
