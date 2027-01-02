/** The ward the site started with. Addresses from before there were several wards still mean this one. */
export const FIRST_WARD = 'provo-ysa-172'

/**
 * A ward's address, like "provo-ysa-172": lowercase words and numbers with at least one hyphen.
 * No page or folder at the top of the site has a hyphen in its name, so a ward never hides one.
 */
export const isWardSlug = (text: string) => /^[a-z0-9]+(-[a-z0-9]+)+$/.test(text) && text.length <= 60

/** An address for a ward with this name: "Orchard 7th Ward" becomes "orchard-7". It may still need a hyphen. */
export const suggestSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/(\d)(st|nd|rd|th)\b/g, '$1')
    .replace(/\b(ward|branch)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/, '')

/** The first part of each page's address from before there were several wards. Every one is the first ward's. */
export const OLD_PAGES = [
  'calendar', 'appt', 'b', 'sunday', 'sacrament', 'activities', 'birthdays', 'callings',
  'survey', 'prayer', 'datenight', 'photos', 'rideshare', 'hegroups', 'flashcards', 'musical',
  'rsvp', 'welcome', 'terms', 'privacy', 'portal',
]

/**
 * Endpoints that aren't inside a ward. Signing in goes by the account, private links and photos by
 * what they point to, and the rest are called by a service.
 */
const SITE_PATHS =
  /^\/api\/(health|wards|uploads\/.*|bird\/.*|cron\/.*|calendar\/(ward\.ics|google\/callback|feed\/.*)|portal\/(login|logout|me|password|link(\/check|\/password)?|google(\/callback)?))$/

export const isSitePath = (path: string) => SITE_PATHS.test(path.split('?')[0])

/** Where an endpoint from shared/contract.ts really is: "/api/events" becomes "/api/wards/provo-ysa-172/events". */
export const wardApi = (path: string, slug: string) =>
  isSitePath(path) ? path : path.replace(/^\/api\//, `/api/wards/${slug}/`)

/** The ward's four numbers, for a phone to save as contacts. */
export const contactsPath = (slug: string) => `/api/wards/${slug}/contacts.vcf` as const

/** Tells a phone what to call the ward's site on its home screen. */
export const manifestPath = (slug: string) => `/api/wards/${slug}/manifest.webmanifest` as const
