import 'dotenv/config'

export function databaseUrl() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.')
  return url
}

export function databaseHost(url: string) {
  try {
    return new URL(url).hostname
  } catch {
    return 'unknown host'
  }
}

/**
 * Whether scripts may change or erase it without asking. LOCAL_DATABASE_HOST names one hosted database that's only for
 * local work. It's an address and not a yes or no, so pointing DATABASE_URL at the real database still counts as real.
 */
export function isLocalDatabase(url: string) {
  const host = databaseHost(url)
  return ['localhost', '127.0.0.1', '[::1]'].includes(host) || host === process.env.LOCAL_DATABASE_HOST
}
