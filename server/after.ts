import { host } from './host.ts'

const running = new Set<Promise<void>>()

/**
 * Work nobody should wait for, like telling Google about a booking. The host keeps the server alive
 * until it's done. It can still be cut short, so whatever runs here must be caught up some other way.
 */
export function after(what: string, work: () => Promise<unknown>) {
  const task = work()
    .then(
      () => {},
      (err: unknown) => console.error(`${what} failed: ${err instanceof Error ? err.name : 'unknown error'}`),
    )
    .finally(() => running.delete(task))
  running.add(task)
  host().keepAlive(task)
}

/** Waits for everything started so far. For tests. */
export const settled = async () => {
  while (running.size > 0) await Promise.all(running)
}
