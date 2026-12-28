/**
 * What a leader's own calendar shows for every appointment. Calendars appear on lock screens and
 * shared screens, so this never says who it's with, what it's for, or that there's a note.
 */
export const ON_CALENDAR = {
  title: 'Ward appointment',
  details: 'Sign in to the ward portal to see who it’s with.',
  path: '/portal/appointments',
} as const

/** Google reads our calendar's name to the leader, so say whose it is. */
export const CALENDAR_NAME = 'Ward appointments'

/**
 * on: connects real Google accounts. simulated: a stand-in, so the page can be tried without Google.
 * off: the live site has no Google keys yet.
 */
export type GoogleMode = 'on' | 'simulated' | 'off'

/** How connecting Google went, in the address it sends the leader back to. */
export const GOOGLE_RESULTS = ['connected', 'declined', 'permissions', 'failed'] as const
export type GoogleResult = (typeof GOOGLE_RESULTS)[number]

/** A ward's public calendar, which anyone can follow. People's calendar apps save this address, so never change it. */
export const wardFeedPath = (slug: string) => `/api/wards/${slug}/calendar.ics` as const

/** Where the first ward's calendar was before there were several. Apps that saved it still read it. */
export const FIRST_WARD_FEED_PATH = '/api/calendar/ward.ics'

/** Where to follow a calendar from each app. `url` is the feed's full address. */
export const followLinks = (url: string) => {
  const webcal = url.replace(/^https?:/, 'webcal:')
  return { apple: webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` }
}
