import { fillIn } from './outreach.ts'
import { asWritten, TEMPLATES, type TemplateKey } from './templates.ts'
import { sayDate, sayTime } from './time.ts'

/**
 * What texts about an appointment say. The demo uses these too, so it always shows the real words.
 * Never what the appointment is for. Phones show texts on their lock screens. The page behind the link says who and where.
 */
const about = (template: TemplateKey, startsAt: Date, link: string) => ({
  body: fillIn(TEMPLATES[template].body, { date: sayDate(startsAt), time: sayTime(startsAt), link }),
  used: asWritten(template),
})

/** `link` is the private one, to see, move or cancel it. */
export const bookedText = (startsAt: Date, link: string) => about('appointment_booked', startsAt, link)
export const movedText = (startsAt: Date, link: string) => about('appointment_changed', startsAt, link)
export const reminderText = (startsAt: Date, link: string) => about('appointment_reminder', startsAt, link)
/** `link` is the ordinary booking page. */
export const cancelledText = (startsAt: Date, link: string) => about('appointment_canceled', startsAt, link)
