import { ORGANIZATIONS, readerOf, type NumberGroup, type Organization } from './texting.ts'

/** What a portal account may work on. Every portal route names one of these. */
export const PERMISSIONS = [
  'accounts',
  'announcements',
  'appointments',
  /** Reading what members wrote to the leader they're meeting. */
  'appointment_notes',
  /** What people can book, and which leaders hold it. */
  'appointment_types',
  'events',
  'leaders',
  /** Saying which member a phone number belongs to. */
  'match_numbers',
  'members',
  /** Reading the ward's texts and answering them. */
  'messages',
  'photos',
  'prayers',
  'sacrament',
  /** Leaders' hours and days off. */
  'schedules',
  'settings',
  'signups',
  /** Saying which wards may text, and what their texts call them. Only the site's owner. */
  'text_wards',
] as const

export type Permission = (typeof PERMISSIONS)[number]

export const ROLES = ['bishopric', 'secretary', 'clerk', 'activities', ...ORGANIZATIONS] as const
export type WardRole = (typeof ROLES)[number]
/** ROLES are the ones a ward can give out. `site_owner` is whoever runs the site, and only signing in with Google gives it. */
export type Role = WardRole | 'site_owner'

export const ROLE_LABELS: Record<Role, string> = {
  bishopric: 'Bishopric',
  secretary: 'Executive secretaries',
  clerk: 'Clerks',
  activities: 'Activities and committees',
  elders_quorum: 'Elders Quorum presidency',
  relief_society: 'Relief Society presidency',
  site_owner: 'Runs this site',
}

// A presidency works only with its own leaders, members and texts. Every route here checks presidencyOf().
const PRESIDENCY: readonly Permission[] = ['appointments', 'messages', 'schedules']

// Appointments can hold private notes to the bishop. Secretaries schedule, but only the bishopric reads the notes.
const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  bishopric: PERMISSIONS.filter((permission) => permission !== 'text_wards'),
  secretary: [
    'announcements',
    'appointment_types',
    'appointments',
    'events',
    'match_numbers',
    'members',
    'messages',
    'sacrament',
    'schedules',
  ],
  clerk: [
    'announcements',
    'events',
    'leaders',
    'members',
    'photos',
    'prayers',
    'sacrament',
    'settings',
    'signups',
  ],
  activities: ['announcements', 'events', 'photos', 'signups'],
  elders_quorum: PRESIDENCY,
  relief_society: PRESIDENCY,
  // Notes to a ward's bishop are for that ward's bishopric.
  site_owner: PERMISSIONS.filter((permission) => permission !== 'appointment_notes'),
}

export function can(role: Role, permission: Permission) {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

/** The presidency an account belongs to. Null means it isn't limited to one. */
export const presidencyOf = (role: Role): Organization | null => ORGANIZATIONS.find((o) => o === role) ?? null

/** Whether an account can open what people text to a number. The bishopric and secretaries read all four, and a presidency its own. */
export const canOpenInbox = (role: Role, group: NumberGroup) =>
  can(role, 'messages') && (presidencyOf(role) === null || presidencyOf(role) === readerOf(group))
