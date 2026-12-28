import type { ApiKey } from '../../shared/contract.ts'

/** Something that answers in the server's place. Only the demo has one: see demoWard.ts. */
export type Pretend = {
  answer: (key: ApiKey, request: object) => Promise<unknown>
  /** The demo's clock, which can skip ahead and is never too late to send a list. */
  now: () => Date
  /** Calls back whenever anything changes. */
  subscribe: (onChange: () => void) => () => void
}

/** Null everywhere but /demo. While it's set, api() never reaches the network. */
export let pretend: Pretend | null = null

/** There's no way back, because /demo is its own page load. */
export function startPretending(instead: Pretend) {
  pretend = instead
}
