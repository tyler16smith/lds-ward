import { waitUntil } from '@vercel/functions'

const running = new Set<Promise<void>>()

/**
 * Work nobody should wait for, like telling Google about a booking. Vercel keeps the function alive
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
  waitUntil(task)
}

/** Waits for everything started so far. For tests. */
export const settled = async () => {
  while (running.size > 0) await Promise.all(running)
}
