/** The few parts of Cloudflare this uses. */
declare module 'cloudflare:workers' {
  export function waitUntil(work: Promise<unknown>): void
}
