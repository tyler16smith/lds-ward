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

export function isLocalDatabase(url: string) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(databaseHost(url))
}
