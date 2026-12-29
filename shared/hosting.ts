/** Redirects and security headers, for the Worker, the dev server and `npm run preview`. vercel.json has the same ones until it's removed. */

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

/** Addresses from before there were several wards. A part that starts with ":" matches anything. */
export const REDIRECTS = [
  { source: '/calendar', destination: '/provo-ysa-172/calendar' },
  { source: '/appt', destination: '/provo-ysa-172/appt' },
  { source: '/appt/change', destination: '/provo-ysa-172/appt/change' },
  { source: '/b/:token', destination: '/provo-ysa-172/b/:token' },
  { source: '/sunday', destination: '/provo-ysa-172/sunday' },
  { source: '/sacrament', destination: '/provo-ysa-172/sacrament' },
  { source: '/activities', destination: '/provo-ysa-172/activities' },
  { source: '/birthdays', destination: '/provo-ysa-172/birthdays' },
  { source: '/callings', destination: '/provo-ysa-172/callings' },
  { source: '/survey', destination: '/provo-ysa-172/survey' },
  { source: '/prayer', destination: '/provo-ysa-172/prayer' },
  { source: '/datenight', destination: '/provo-ysa-172/datenight' },
  { source: '/photos', destination: '/provo-ysa-172/photos' },
  { source: '/rideshare', destination: '/provo-ysa-172/rideshare' },
  { source: '/hegroups', destination: '/provo-ysa-172/hegroups' },
  { source: '/flashcards', destination: '/provo-ysa-172/flashcards' },
  { source: '/musical', destination: '/provo-ysa-172/musical' },
  { source: '/rsvp', destination: '/provo-ysa-172/rsvp' },
  { source: '/welcome', destination: '/provo-ysa-172/welcome' },
  { source: '/terms', destination: '/provo-ysa-172/terms' },
  { source: '/privacy', destination: '/provo-ysa-172/privacy' },
  { source: '/portal', destination: '/provo-ysa-172/portal' },
  { source: '/portal/:section', destination: '/provo-ysa-172/portal/:section' },
  { source: '/manifest.webmanifest', destination: '/api/wards/provo-ysa-172/manifest.webmanifest' },
]

const matchers = (redirects: typeof REDIRECTS) =>
  redirects.map(({ source, destination }) => ({ from: new RegExp(`^${source.replace(/:\w+/g, '([^/]+)')}$`), destination }))

/** Where an old address goes now, or null. */
export function redirectFrom({ pathname, search }: URL, redirects = REDIRECTS) {
  for (const { from, destination } of matchers(redirects)) {
    const match = from.exec(pathname)
    if (match) return destination.replace(/:\w+/, () => match[1]) + search
  }
  return null
}

/** The real site has one address, so www and http go to it. Null when this is already it. */
export const mainAddress = ({ origin, pathname, search }: URL, site: string | null) =>
  site && origin !== site ? site + pathname + search : null

/** Booking links hold a secret, so no other site is told the address. */
export const isBookingLink = (pathname: string) => /^(\/[^/]+)?\/b\//.test(pathname)

/** The front page's file has the pitch to leaders in its link preview. Every ward page uses the other one. */
export const pageFor = (pathname: string) => (['/', '/start', '/demo', '/texts', '/ended'].includes(pathname) ? '/index.html' : '/ward.html')
