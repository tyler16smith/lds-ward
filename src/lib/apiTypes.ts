import type { Api, ApiKey, Json } from '../../shared/contract.ts'

/** What each endpoint takes and answers, as the browser sees it. */
export type Response<K extends ApiKey> = Json<Api[K]['res']>

type Part<K extends ApiKey, Name extends string> = Api[K] extends Record<Name, infer V> ? Record<Name, V> : unknown
export type Request<K extends ApiKey> = Part<K, 'body'> &
  Part<K, 'query'> &
  (K extends `${string}/:id${string}` ? { id: number } : unknown) &
  (K extends `${string}/:token${string}` ? { token: string } : unknown)

/** Options can be left out only when the endpoint takes none. */
export type RequestArgs<K extends ApiKey> = unknown extends Request<K> ? [] : [Request<K>]
