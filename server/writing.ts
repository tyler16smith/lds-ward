import { eq } from 'drizzle-orm'
import { fillIn, hasDate, hasLink, unknownBlanks, whyTooLong } from '../shared/outreach.ts'
import { datePage, eventPage, fitsType, otherLinks, templateOf, templatesFor, type TemplateKey, type Used } from '../shared/templates.ts'
import { numberForList, plainPunctuation, usualCategory, type TextCategory } from '../shared/texting.ts'
import { sayDate, sayTime, wardInstant, wardToday } from '../shared/time.ts'
import { db } from './db.ts'
import { appUrl } from './host.ts'
import { badRequest, conflict, only } from './http.ts'
import type { Presidency } from './presidency.ts'
import { events } from './schema.ts'
import { inWard, smsNameOf, type Ward } from './ward.ts'

/** Checks what a leader wrote before anyone is texted. The page warns first, but only this is certain. */

/** Whether leaders can write their own words. A mistyped setting means no, because it was meant to change something. */
export const freeformAllowed = () => ['', 'on'].includes((process.env.FREEFORM_SMS_ENABLED ?? '').trim().toLowerCase())

export const FREEFORM_OFF = 'Only the ready-made messages can be sent right now, without changes.'

/** Whether a saved message's words can go out now. Ones the site writes itself always can. */
export const mayGo = ({ kind, template, edited }: { kind: string; template?: string | null; edited?: boolean | null }) =>
  kind === 'automatic' || (Boolean(template) && edited === false) || freeformAllowed()

/** Refuses links to other sites, and anything too long. */
export function checkWords(ward: Ward, body: string, about: { group: ReturnType<typeof numberForList>; author: string | null }) {
  const [link] = otherLinks(body, new URL(appUrl() ?? 'http://localhost').host)
  if (link) throw badRequest(`Texts can only link to this site, so take out ${link}.`)
  const tooLong = whyTooLong(body, { smsName: smsNameOf(ward), ...about })
  if (tooLong) throw badRequest(tooLong)
}

export type Message = {
  body: string
  template?: TemplateKey | null
  category?: TextCategory | null
  eventId?: number | null
  date?: string | null
}

export type Prepared = {
  body: string
  typeId: number | null
  /** The ward page its link opens, if it isn't a booking link. */
  page: string | null
  category: TextCategory
} & ({ [K in keyof Used]: null } | Used)

/** Fills in the date and time, and works out where the link goes. The caller has looked up the appointment type. */
export async function prepare(
  ward: Ward,
  presidency: Presidency,
  message: Message,
  type: { id: number; slug: string } | null,
  author: string | null,
): Promise<Prepared> {
  const { template: key } = message
  if (key && !templatesFor(presidency).includes(key)) throw badRequest('Choose a message from the list.')
  const template = key ? templateOf(key) : null
  let body = plainPunctuation(message.body.trim())
  const edited = body !== template?.body
  if (edited && !freeformAllowed()) throw conflict(FREEFORM_OFF)

  const typeId = type?.id ?? null
  if (template?.needs === 'type' && typeId === null) throw badRequest('Choose what to invite them to book.')
  // Otherwise a text about tithing could open a ministering interview.
  if (key && !fitsType(key, type?.slug ?? null, presidency)) throw badRequest('That message doesn’t match what its link books. Choose the template again.')
  let page: string | null = template?.page ?? null
  if (message.eventId) {
    const event = only(
      await db.select().from(events).where(inWard(events, ward, eq(events.id, message.eventId))),
      'That event no longer exists.',
    )
    if (event.date < wardToday()) throw badRequest('That event has already happened.')
    const time = event.startTime?.slice(0, 5)
    body = fillIn(body, {
      date: sayDate(wardInstant(event.date, '12:00')),
      time: time ? sayTime(wardInstant(event.date, time)) : null,
    })
    page = eventPage(event.id)
  } else if (message.date) {
    body = fillIn(body, { date: sayDate(wardInstant(message.date, '12:00')) })
    page = datePage(message.date)
  }
  if (template?.needs === 'event' && !message.eventId) throw badRequest('Choose the event.')
  if (template?.needs === 'date' && !message.date) throw badRequest('Choose the date.')
  if (hasDate(body)) throw badRequest('We can’t fill in the date or time. Type them, or choose an event.')
  const unknown = unknownBlanks(body)
  if (unknown.length > 0) throw badRequest(`We can’t fill in ${unknown.join(', ')}.`)
  if (hasLink(body) && typeId === null && page === null) throw badRequest('Choose what the link opens.')
  if (typeId !== null) page = null

  const group = numberForList(presidency, typeId)
  if (template && !template.groups.includes(group)) throw badRequest('That message goes from a different number.')
  if (edited) checkWords(ward, body, { group, author })
  return {
    body,
    typeId,
    page,
    // An unedited template is always about the same thing. Otherwise people could get what they turned off.
    category: template && !edited ? template.category : (message.category ?? template?.category ?? usualCategory(presidency, typeId)),
    ...(key && template ? { template: key, templateVersion: template.version, edited } : { template: null, templateVersion: null, edited: null }),
  }
}
