import type { Api, ApiKey, Json } from '../../shared/contract.ts'
import { isSitePath, wardApi } from '../../shared/wards.ts'
import { wardSlug } from './ward'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export type Response<K extends ApiKey> = Json<Api[K]['res']>

type Part<K extends ApiKey, Name extends string> = Api[K] extends Record<Name, infer V> ? Record<Name, V> : unknown
export type Request<K extends ApiKey> = Part<K, 'body'> &
  Part<K, 'query'> &
  (K extends `${string}/:id${string}` ? { id: number } : unknown) &
  (K extends `${string}/:token${string}` ? { token: string } : unknown)

/** Options can be left out only when the endpoint takes none. */
export type RequestArgs<K extends ApiKey> = unknown extends Request<K> ? [] : [Request<K>]

/** Calls an endpoint from shared/contract.ts in this page's ward, such as api('DELETE /api/portal/events/:id', { id }). */
export async function api<K extends ApiKey>(key: K, ...args: RequestArgs<K>): Promise<Response<K>> {
  const { id, token, body, query } = (args[0] ?? {}) as {
    id?: number
    token?: string
    body?: unknown
    query?: Record<string, string>
  }
  const [method, name] = key.split(' ')
  if (!wardSlug && !isSitePath(name)) throw new Error(`${name} is only for pages inside a ward.`)
  const template = wardSlug ? wardApi(name, wardSlug) : name
  const path = template.replace(':id', String(id)).replace(':token', encodeURIComponent(token ?? '')) + (query ? `?${new URLSearchParams(query)}` : '')
  const isForm = body instanceof FormData
  let res: globalThis.Response
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined || isForm ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Couldn’t reach the ward site. Check your connection and try again.', 0)
  }
  const data = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) throw new ApiError(data?.error ?? 'Something went wrong. Please try again.', res.status)
  return data as Response<K>
}
