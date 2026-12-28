import type { Organization } from './texting.ts'

/** Callings: who holds each one, and where it's shown. */

/** What a calling nobody holds has for a name. Pages for leaders say "Vacant" instead. */
export const VACANT = 'TBD'
export const isVacant = ({ name }: { name: string }) => name.trim().toUpperCase() === VACANT

/** Groups for the list of callings, in order. They only sort it: a leader's presidency is what gives access. */
export const AREAS = [
  'bishopric',
  'elders_quorum',
  'relief_society',
  'sunday_school',
  'activities',
  'missionary',
  'temple_family_history',
  'music',
  'other',
] as const
export type Area = (typeof AREAS)[number]

export const AREA_LABELS: Record<Area, string> = {
  bishopric: 'Bishopric and clerks',
  elders_quorum: 'Elders Quorum',
  relief_society: 'Relief Society',
  sunday_school: 'Sunday School',
  activities: 'Activities and home evening',
  missionary: 'Missionary work',
  temple_family_history: 'Temple and family history',
  music: 'Music',
  other: 'Other callings',
}

const AREA_WORDS: [RegExp, Area][] = [
  [/elders quorum/i, 'elders_quorum'],
  [/relief society/i, 'relief_society'],
  [/sunday school/i, 'sunday_school'],
  [/\b(bishop|clerk|executive secretary)/i, 'bishopric'],
]
/** The area a calling is probably in, for one that comes from a file. */
export const guessArea = (calling: string): Area => AREA_WORDS.find(([words]) => words.test(calling))?.[1] ?? 'other'

/** Suggestions while typing a calling. Anything else works too. */
export const USUAL_CALLINGS: Record<Area, string[]> = {
  bishopric: ['Bishop', '1st Counselor', '2nd Counselor', 'Ward Executive Secretary', 'Assistant Executive Secretary', 'Ward Clerk', 'Assistant Clerk'],
  elders_quorum: ['Elders Quorum President', 'Elders Quorum 1st Counselor', 'Elders Quorum 2nd Counselor', 'Elders Quorum Secretary', 'Elders Quorum Teacher'],
  relief_society: ['Relief Society President', 'Relief Society 1st Counselor', 'Relief Society 2nd Counselor', 'Relief Society Secretary', 'Relief Society Teacher'],
  sunday_school: ['Sunday School President', 'Sunday School 1st Counselor', 'Sunday School 2nd Counselor', 'Sunday School Teacher'],
  activities: ['Activities Chair', 'Activities Committee Member', 'Home Evening Chair', 'Home Evening Group Leader'],
  missionary: ['Ward Mission Leader', 'Ward Missionary'],
  temple_family_history: ['Temple and Family History Leader', 'Temple and Family History Consultant'],
  music: ['Music Coordinator', 'Chorister', 'Organist', 'Choir Director'],
  other: ['Greeter', 'Emergency Preparedness Specialist', 'Technology Specialist'],
}

/**
 * Whether this is someone people make appointments with, rather than a teacher or a committee member.
 * Menus for choosing a leader offer only these.
 */
export const isWardLeader = (row: { name: string; listed: boolean; organization: Organization | null; takesAppointments: boolean }) =>
  row.takesAppointments || (!isVacant(row) && (row.listed || row.organization !== null))
