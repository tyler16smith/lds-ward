import { ORGANIZATIONS, type NumberGroup, type Organization, type TextCategory } from './texting.ts'

/**
 * The messages the ward starts from. Carriers approve these words, so change one with care, and raise its version
 * when you do. Each fits in one text with the longest ward name. tests/templates.test.ts checks.
 */

/** What a leader has to choose before the blanks can be filled in. */
export type Needs = 'type' | 'event' | 'date' | null

type Template = {
  version: number
  /** What leaders see in the menu. Empty for the ones that go out by themselves. */
  label?: string
  groups: readonly NumberGroup[]
  category: TextCategory
  body: string
  needs: Needs
  /** The page its link opens, if nothing has to be chosen. */
  page?: string
}

const PRESIDENCIES = ORGANIZATIONS
const APPOINTMENTS = ['executive_secretary', ...PRESIDENCIES] as const

export const TEMPLATES = {
  // Leaders choose these.
  appointment_invite: {
    version: 1,
    label: 'Schedule a time',
    groups: ['executive_secretary'],
    category: 'appointments',
    body: 'Please schedule a time with the bishopric: {link}',
    needs: 'type',
  },
  tithing_declaration: {
    version: 1,
    label: 'Tithing declaration',
    groups: ['executive_secretary'],
    category: 'appointments',
    body: 'Tithing declaration is open. Pick a time: {link}',
    needs: 'type',
  },
  ministering_interview: {
    version: 1,
    label: 'Ministering interview',
    groups: PRESIDENCIES,
    category: 'ministering',
    body: 'Pick a time for a ministering interview: {link}',
    needs: 'type',
  },
  presidency_invite: {
    version: 1,
    label: 'Schedule a time',
    groups: PRESIDENCIES,
    category: 'appointments',
    body: 'Please schedule a time with the presidency: {link}',
    needs: 'type',
  },
  ministering_reminder: {
    version: 1,
    label: 'Ministering reminder',
    groups: PRESIDENCIES,
    category: 'ministering',
    body: 'A friendly reminder to reach out to those you minister to.',
    needs: null,
  },
  org_activity: {
    version: 1,
    label: 'Activity',
    groups: PRESIDENCIES,
    category: 'activities',
    body: "You're invited to an activity {date} at {time}. Details: {link}",
    needs: 'event',
  },
  ward_activity: {
    version: 1,
    label: 'Ward activity',
    groups: ['ward'],
    category: 'activities',
    body: 'Ward activity {date} at {time}. Details: {link}',
    needs: 'event',
  },
  ward_activity_reminder: {
    version: 1,
    label: 'Ward activity reminder',
    groups: ['ward'],
    category: 'activities',
    body: 'Reminder: ward activity {date} at {time}. Details: {link}',
    needs: 'event',
  },
  schedule_change: {
    version: 1,
    label: 'Meeting times changed',
    groups: ['ward'],
    category: 'schedule',
    body: 'Church meeting times changed for {date}. Details: {link}',
    needs: 'date',
  },
  event_canceled: {
    version: 1,
    label: 'Event canceled',
    groups: ['ward'],
    category: 'schedule',
    body: 'The event on {date} is canceled. Details: {link}',
    needs: 'date',
  },
  announcement: {
    version: 1,
    label: 'New announcement',
    groups: ['ward'],
    category: 'announcements',
    body: 'New ward announcement: {link}',
    needs: null,
    page: '/',
  },
  // These go out by themselves. shared/appointmentTexts.ts fills them in.
  appointment_booked: {
    version: 1,
    groups: APPOINTMENTS,
    category: 'appointments',
    body: "You're booked for {date} at {time}. Details: {link}",
    needs: null,
  },
  appointment_reminder: {
    version: 1,
    groups: APPOINTMENTS,
    category: 'appointments',
    body: 'Reminder: your appointment is {date} at {time}. Details: {link}',
    needs: null,
  },
  appointment_changed: {
    version: 1,
    groups: APPOINTMENTS,
    category: 'appointments',
    body: 'Your appointment was changed. New time: {link}',
    needs: null,
  },
  appointment_canceled: {
    version: 1,
    groups: APPOINTMENTS,
    category: 'appointments',
    body: 'Your {date} appointment is canceled. Rebook: {link}',
    needs: null,
  },
} as const satisfies Record<string, Template>

export type TemplateKey = keyof typeof TEMPLATES
export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as [TemplateKey, ...TemplateKey[]]
export const templateOf = (key: TemplateKey): Template => TEMPLATES[key]

/** The words a text started from, saved with it. */
export type Used = { template: TemplateKey; templateVersion: number; edited: boolean }
export const asWritten = (template: TemplateKey): Used => ({ template, templateVersion: TEMPLATES[template].version, edited: false })

/** The templates a leader can start from. Null is the bishopric, which has two numbers. */
export const templatesFor = (presidency: Organization | null) =>
  TEMPLATE_KEYS.filter((key) => {
    const { label, groups } = templateOf(key)
    return label !== undefined && groups.some((g) => (presidency ? g === presidency : g === 'executive_secretary' || g === 'ward'))
  })

/** The words that go with an appointment type. A type without its own gets the general ones. */
export function templateForType(slug: string, presidency: Organization | null): TemplateKey {
  if (presidency) return slug === 'ministering' ? 'ministering_interview' : 'presidency_invite'
  return slug === 'tithing' ? 'tithing_declaration' : 'appointment_invite'
}

/** Whether a template's words are about what its link books. `slug` is the appointment type's, or null if it books nothing. */
export const fitsType = (key: TemplateKey, slug: string | null, presidency: Organization | null) =>
  slug === null ? templateOf(key).needs !== 'type' : templateForType(slug, presidency) === key

// Where a link goes, when it isn't someone's own booking link.

export const eventPage = (id: number) => `/calendar?event=${id}`
export const datePage = (date: string) => `/calendar?date=${date}`

/** What a page made above is about. */
export function pageAbout(page: string | null): { eventId: number | null; date: string | null } {
  const event = /^\/calendar\?event=(\d+)$/.exec(page ?? '')
  const date = /^\/calendar\?date=(\d{4}-\d\d-\d\d)$/.exec(page ?? '')
  return { eventId: event ? Number(event[1]) : null, date: date?.[1] ?? null }
}

// Free-form messages

const ANY_LINK = /(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)+(?:com|org|net|edu|gov|info|app|io|co|us|me|ly|gl|gg|be|link|site|page|church|dev|xyz|biz|store|shop|tv)\b(?:\/\S*)?/gi

/** Links in a message that go to someone else's site. Carriers block texts that hide where a link goes. */
export function otherLinks(body: string, ourHost: string) {
  return [...body.matchAll(ANY_LINK)].flatMap(([link]) => {
    try {
      return new URL(/^https?:/i.test(link) ? link : `https://${link}`).host === ourHost ? [] : [link.replace(/[.,!?)]+$/, '')]
    } catch {
      return [link]
    }
  })
}

const NOT_FOR_TEXTS: Record<string, RegExp> = {
  'selling something': /\b(for sale|discount|coupon|promo|buy (?:now|one|my|our)|% off|limited time|free trial|my business|venmo|cash ?app|zelle|paypal)\b/i,
  'raising money': /\b(fundrais\w*|donat\w*|go ?fund ?me|pledge|raffle)\b/i,
  politics: /\b(vote for|campaign|candidate|ballot|petition|election|republican|democrat\w*|congress\w*|senator)\b/i,
}
/** What a message seems to be about that people didn't sign up for. Only a warning, because it can be wrong. */
export const seemsAbout = (body: string) => Object.keys(NOT_FOR_TEXTS).filter((what) => NOT_FOR_TEXTS[what].test(body))
