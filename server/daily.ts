import { and, eq, isNotNull, lt, notExists, or, sql } from 'drizzle-orm'
import { syncCalendars } from './calendars.ts'
import { db } from './db.ts'
import { deleteOldLinks } from './links.ts'
import { deleteOldPasswordLinks } from './password-links.ts'
import { deleteOldPhones } from './phones.ts'
import { purgeLimits } from './rate-limit.ts'
import { appointments, outreach, sessions, textMessages, textThreads } from './schema.ts'
import { deleteOldHeld } from './routing.ts'
import { deleteOldReports } from './safety.ts'
import { giveUpOnQueued, scheduleMissingReminders } from './texting.ts'

const DAY = 24 * 60 * 60 * 1000
const daysAgo = (days: number) => new Date(Date.now() - days * DAY)

/** Texts are kept for a year. */
async function deleteOldTexts() {
  const rows = await db.delete(textMessages).where(lt(textMessages.createdAt, daysAgo(365))).returning({ id: textMessages.id })
  await db
    .delete(textThreads)
    .where(notExists(db.select({ id: textMessages.id }).from(textMessages).where(eq(textMessages.threadId, textThreads.id))))
  return rows.length
}

/** Lists go with their texts. Before them, so a list never looks like it still has texts to send. */
async function deleteOldLists() {
  return (await db.delete(outreach).where(lt(outreach.createdAt, daysAgo(365))).returning({ id: outreach.id })).length
}

/** Notes to a leader, and the private link, go 90 days after the appointment. */
async function forgetOldNotes() {
  const rows = await db
    .update(appointments)
    .set({ notes: null, manageToken: null })
    .where(
      and(
        // Very old bookings may have no time, so go by when they were made. The date is sent as text,
        // because some database drivers refuse a Date that isn't compared with a column.
        sql`COALESCE(${appointments.startsAt}, ${appointments.createdAt}) < ${daysAgo(90).toISOString()}::timestamptz`,
        or(isNotNull(appointments.notes), isNotNull(appointments.manageToken)),
      ),
    )
    .returning({ id: appointments.id })
  return rows.length
}

async function deleteOldSessions() {
  return (await db.delete(sessions).where(lt(sessions.expiresAt, new Date())).returning({ id: sessions.id })).length
}

const steps = {
  remindersSet: scheduleMissingReminders,
  textsGivenUpOn: giveUpOnQueued,
  listsDeleted: deleteOldLists,
  textsDeleted: deleteOldTexts,
  notesForgotten: forgetOldNotes,
  sessionsDeleted: deleteOldSessions,
  phonesForgotten: deleteOldPhones,
  heldTextsDeleted: deleteOldHeld,
  linksDeleted: deleteOldLinks,
  passwordLinksDeleted: deleteOldPasswordLinks,
  reportsDeleted: deleteOldReports,
  calendarsSynced: syncCalendars,
}

/**
 * Runs once a day (see `crons` in vercel.json). Vercel can skip a run or repeat one, so every step
 * looks at what's left to do instead of counting on yesterday. One step failing doesn't stop the rest.
 */
export async function dailyJob() {
  const done: Partial<Record<keyof typeof steps, number>> = {}
  const failed: string[] = []
  for (const [name, step] of Object.entries(steps)) {
    try {
      done[name as keyof typeof steps] = await step()
    } catch (err) {
      failed.push(name)
      console.error(`Daily job: ${name} failed: ${err instanceof Error ? err.name : 'unknown error'}`)
    }
  }
  await purgeLimits().catch(() => failed.push('limits'))
  return { ...done, failed }
}
