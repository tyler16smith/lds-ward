import type { Json, WardEvent } from './contract.ts'
import { wardInstant } from './time.ts'

/** Writes calendar files (iCalendar), for one event or for a calendar someone subscribes to. */

export const icsText = (value: string) => value.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
export const icsStamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '')

// Calendar files allow 75 bytes on a line. Longer ones continue after a space.
function icsFold(line: string) {
  const encoder = new TextEncoder()
  let out = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (bytes + size > 74) {
      out += '\r\n '
      bytes = 0
    }
    out += char
    bytes += size
  }
  return out
}

/** `about` is lines for the whole calendar, and each event is its own lines. */
export const icsFile = (events: string[][], about: string[] = []) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ward site//Calendar//EN',
    ...about,
    ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']),
    'END:VCALENDAR',
    '',
  ]
    .map(icsFold)
    .join('\r\n')

/** Asks apps to look again every hour. Apple and Outlook listen. Google takes its time. */
export const icsCalendar = (name: string) => [
  `X-WR-CALNAME:${icsText(name)}`,
  'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  'X-PUBLISHED-TTL:PT1H',
]

/** One ward event's lines. Timed events with no end time last an hour. */
export const wardEventLines = (event: Json<WardEvent>, now: Date) => [
  `UID:event-${event.id}@ysa-172nd-ward`,
  `DTSTAMP:${icsStamp(now)}`,
  ...(event.startTime
    ? [
        `DTSTART:${icsStamp(wardInstant(event.date, event.startTime))}`,
        event.endTime ? `DTEND:${icsStamp(wardInstant(event.date, event.endTime))}` : 'DURATION:PT1H',
      ]
    : [`DTSTART;VALUE=DATE:${event.date.replaceAll('-', '')}`]),
  `SUMMARY:${icsText(event.title)}`,
  ...(event.location ? [`LOCATION:${icsText(event.location)}`] : []),
  ...(event.description ? [`DESCRIPTION:${icsText(event.description)}`] : []),
]
