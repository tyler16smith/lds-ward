import { sayTime, sayWhen } from './time.ts'

/**
 * What texts about an appointment say. The demo uses these too, so it always shows the real words.
 * Never what the appointment is for. Phones show texts on their lock screens.
 */
export type AppointmentAbout = {
  leaderName: string | null
  startsAt: Date
  address?: string | null
  /** The private link to move or cancel it. */
  changeLink: string | null
}

const withLeader = ({ leaderName }: AppointmentAbout) => (leaderName ? ` with ${leaderName}` : '')
const at = ({ address }: AppointmentAbout) => (address ? `, ${address}` : '')
const change = ({ changeLink }: AppointmentAbout) => (changeLink ? ` Change it: ${changeLink}` : '')

export const bookedText = (about: AppointmentAbout) =>
  `You're set${withLeader(about)}, ${sayWhen(about.startsAt)}${at(about)}.${change(about)}`

export const movedText = (about: AppointmentAbout) =>
  `Your appointment is now ${sayWhen(about.startsAt)}${withLeader(about)}${at(about)}.${change(about)}`

export const cancelledText = (startsAt: Date, bookLink: string) =>
  `Your appointment on ${sayWhen(startsAt)} is cancelled. Book again: ${bookLink}`

export const reminderText = (reminder: 'day' | 'hour', about: AppointmentAbout) =>
  reminder === 'day'
    ? `Reminder: your appointment${withLeader(about)} is ${sayWhen(about.startsAt)}${at(about)}.${change(about)}`
    : `Reminder: your appointment${withLeader(about)} is at ${sayTime(about.startsAt)}.`
