import type { ApiKey } from '../../shared/contract.ts'
import { isSitePath, wardApi } from '../../shared/wards.ts'
import { ApiError } from './apiError.ts'
import type { Request, RequestArgs, Response } from './apiTypes.ts'
import { pretend } from './pretend.ts'
import { wardSlug } from './ward.ts'

export { ApiError }
export type { Request, RequestArgs, Response }

/** Where the page finds a picture or video someone texted. */
export const mediaUrl = (textId: number, file: string) =>
  `${wardApi(`/api/portal/texts/${textId}/media/file`, wardSlug ?? '')}?${new URLSearchParams({ file })}`

/** Calls an endpoint from shared/contract.ts in this page's ward, such as api('DELETE /api/portal/events/:id', { id }). */
export async function api<K extends ApiKey>(key: K, ...args: RequestArgs<K>): Promise<Response<K>> {
  if (pretend) return pretend.answer(key, args[0] ?? {}) as Promise<Response<K>>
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
