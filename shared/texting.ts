/** Who the ward may text, how phone numbers are stored, and what texts say. */

/**
 * on: everyone gets real texts. Only the real site can be in this mode, once TEXTING_TEST_NUMBERS is gone.
 * test: Twilio is set up, but only TEXTING_TEST_NUMBERS get real texts. The real site refuses other numbers
 *   and doesn't offer texts to the public. Anywhere else, other numbers' texts are simulated.
 * simulated: no Twilio keys. Texts are saved and nothing is sent.
 * off: the real site without keys. Nobody is offered texts.
 */
export type TextingMode = 'on' | 'test' | 'simulated' | 'off'

export const GENDERS = ['man', 'woman'] as const
export type Gender = (typeof GENDERS)[number]
export const GENDER_LABELS: Record<Gender, string> = { man: 'Man', woman: 'Woman' }

export const ORGANIZATIONS = ['elders_quorum', 'relief_society'] as const
export type Organization = (typeof ORGANIZATIONS)[number]
export const ORGANIZATION_LABELS: Record<Organization, string> = {
  elders_quorum: 'Elders Quorum',
  relief_society: 'Relief Society',
}

/** A starting suggestion. A leader can choose the other one. */
export function organizationFor(gender: Gender | null | undefined): Organization | null {
  if (!gender) return null
  return gender === 'man' ? 'elders_quorum' : 'relief_society'
}

/** What members agree to on the survey. Carriers check this wording, so change it with care. */
export const textConsent = (wardName: string) =>
  `Text me about appointments, interviews and ward activities from the ${wardName}. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help.`

export const NEEDS_MOBILE = 'Enter a US mobile number, like 801-555-0123, to get texts.'

/** "(801) 555-0123" becomes "+18015550123". Null for anything that isn't clearly one US number. */
export function toMobile(phone: string | null | undefined) {
  const match = /^(?:\+?1)?([2-9]\d{2}[2-9]\d{6})$/.exec((phone ?? '').replace(/[\s().-]/g, ''))
  return match ? `+1${match[1]}` : null
}

export const NO_TEXT_REASONS = {
  no_number: 'No phone number',
  unreadable: 'Phone number can’t be read',
  opted_out: 'Replied STOP',
  no_consent: 'Hasn’t agreed to texts',
  /** The real site is in test mode, and this isn't a test number. */
  testing: 'Not a test number',
} as const
export type NoTextReason = keyof typeof NO_TEXT_REASONS

/** Why we can't text someone, or null if we can. */
export function whyNoText(member: {
  phone: string | null
  mobile: string | null
  textConsentAt: Date | string | null
  /** Whether their number replied STOP. */
  optedOut: boolean
}): NoTextReason | null {
  if (!member.phone) return 'no_number'
  if (!member.mobile) return 'unreadable'
  if (member.optedOut) return 'opted_out'
  return member.textConsentAt ? null : 'no_consent'
}

/**
 * Why a leader can't answer a conversation, or null if they can. Someone who texted us first
 * can be answered. Anyone else has to have agreed. STOP always wins.
 */
export function whyNoReply(thread: { optedOut: boolean; textedUs: boolean; agreed: boolean }): NoTextReason | null {
  if (thread.optedOut) return 'opted_out'
  return thread.textedUs || thread.agreed ? null : 'no_consent'
}

/** The box on the booking form. It covers that appointment only. */
export const APPOINTMENT_TEXT_CONSENT =
  'Text me a confirmation and reminders for this appointment. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help.'

/**
 * Where a text is. Twilio's updates can arrive out of order, so a text only moves to a later step:
 * the numbers say which. See moveForward() in server/texting.ts.
 */
export const TEXT_STEPS = {
  /** Saved here, and on its way to Twilio. */
  queued: 0,
  /** We don't know if Twilio got it. Never sent again on its own, because it may have gone out. */
  unknown: 0,
  /** Twilio will send it later. */
  scheduled: 1,
  /** We asked Twilio not to send it, and it hasn't said yes yet. */
  cancelling: 1,
  sent: 2,
  delivered: 3,
  failed: 3,
  cancelled: 3,
  /** Nothing was really sent, because texting isn't on here. */
  simulated: 3,
  received: 3,
} as const
export type TextStatus = keyof typeof TEXT_STEPS

/** Twilio's words for a text's status, in ours. */
export function fromTwilioStatus(status: string): TextStatus | null {
  switch (status) {
    case 'accepted':
    case 'queued':
    case 'sending':
      return 'queued'
    case 'scheduled':
      return 'scheduled'
    case 'sent':
      return 'sent'
    case 'delivered':
    case 'read':
      return 'delivered'
    case 'failed':
    case 'undelivered':
      return 'failed'
    case 'canceled':
      return 'cancelled'
    default:
      return null
  }
}

/** Twilio's code for someone who replied STOP. */
export const OPTED_OUT_CODE = 21610

const BAD_NUMBER: Record<number, string> = {
  21211: 'this isn’t a working phone number.',
  21408: 'we can’t text numbers in that country.',
  21610: 'they replied STOP.',
  21612: 'we can’t text this number.',
  21614: 'this isn’t a mobile number.',
  30004: 'their phone or carrier blocks our texts.',
  30005: 'this number may not be in service.',
  30006: 'this isn’t a mobile number.',
}

/** Whether trying the same number again would fail the same way. */
export const isBadNumber = (code: number | null) => code !== null && code in BAD_NUMBER

/** Why a text failed, in plain words. Reads after "Not sent: ". */
export function whyNotSent(code: number | null) {
  if (code !== null && BAD_NUMBER[code]) return BAD_NUMBER[code]
  if (code === 30003) return 'their phone was off or had no service.'
  if (code === 30007) return 'the carrier filtered it as spam.'
  if (code === 30034) return 'the ward’s number isn’t registered with the carriers yet.'
  return code === null ? 'something went wrong.' : `something went wrong (Twilio error ${code}).`
}

/** The longest message a leader can type. Leaves room for the words added to a first text. */
export const MAX_TEXT = 1200

/** Every group shares one number, so a text starts with who it's from, like "Relief Society: ". The first one names the ward. */
export const signedText = (organization: Organization | null, body: string) =>
  `${organization ? ORGANIZATION_LABELS[organization] : 'Bishopric'}: ${body}`

const saveNumber = (wardName: string) => `Please save this number as ${wardName}`

/** The first text anyone gets also says which ward this is and how to stop. */
export const firstText = (wardName: string, organization: Organization | null, body: string) =>
  `${signedText(organization, body)}\n\n${saveNumber(wardName)}, and don't text private details. Reply STOP to opt out.`

// Twilio's own list. Used only if Advanced Opt-Out is off and it doesn't say which one was sent.
const STOP_WORDS = ['STOP', 'UNSUBSCRIBE', 'END', 'QUIT', 'STOPALL', 'REVOKE', 'OPTOUT', 'CANCEL']

/** Whether a text asks us to stop or start. */
export function optOutIn(body: string, twilioSays?: string): 'STOP' | 'START' | null {
  if (twilioSays) return twilioSays === 'STOP' || twilioSays === 'START' ? twilioSays : null
  const word = body.trim().toUpperCase()
  if (STOP_WORDS.includes(word)) return 'STOP'
  return word === 'START' || word === 'UNSTOP' ? 'START' : null
}

// Praise and thanks. Not a sad face or a thumbs down, which a leader would want to see.
const HAPPY = new RegExp('👍|👌|🙏|❤|🧡|💛|💚|💙|💜|🖤|🤍|😊|🙂|😀|😁|😃|😄|🥰|😍|🎉|👏|🙌|✅|💯|🤙|🫡', 'gu')
const THANKS = [
  'thanks', 'thank you', 'thanks so much', 'thank you so much', 'many thanks', 'thx', 'ty', 'tysm',
  'got it', 'ok', 'okay', 'k', 'kk', 'done', 'noted', 'will do', 'sounds good', 'sounds great',
  'cool', 'great', 'awesome', 'perfect', 'you too', 'no problem', 'np', 'youre welcome',
].join('|')
const QUICK_WORDS = new RegExp(`^(${THANKS})( (${THANKS}|bishop|president|brother|sister))*$`)
/** What iPhones send to other phones for a tapback, like: Liked “See you Sunday”. */
const TAPBACK = /^((liked|loved|laughed at|emphasized) ["“]|(reacted )?[^\w\s]+ to ["“])/iu

/**
 * Whether a reply needs no answer, like "thanks" or a thumbs up, so no leader is alerted. `answering` is our
 * text before it: if that asked something, a thumbs up is the answer. "Yes" and "no" always count as answers.
 */
export function isQuickAnswer(body: string, answering: string | null) {
  if (answering?.replace(/https?:\/\/\S+/g, '').includes('?')) return false
  const text = body.trim()
  const tapback = TAPBACK.exec(text)?.[0]
  const said = (tapback ? tapback.replace(/^reacted /i, '').replace(/ to ["“]$/, '') : text)
    // Skin tones, and the marks that make a symbol an emoji.
    .replace(/[\u{1F3FB}-\u{1F3FF}]|\u{FE0F}|\u{200D}/gu, '')
  if (tapback && /^\w/.test(said)) return true
  const words = said.replace(HAPPY, ' ').replace(/['’]/g, '').replace(/[.,!\s]+/g, ' ').trim().toLowerCase()
  return words === '' ? said !== '' : QUICK_WORDS.test(words)
}

/** What leaders agree to when they turn on alerts. */
export const ALERT_CONSENT =
  'Text me when someone replies to my texts. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help.'

/** Texts to leaders. They never quote a reply, because phones show texts on their lock screens. */
export const alertsOnText = (wardName: string) =>
  `Reply alerts are on. We'll text you when someone replies. ${saveNumber(wardName)}. Reply STOP to opt out.`
export const alertText = (who: string, toThem: boolean, link: string) =>
  `${who} ${toThem ? 'replied to your text' : 'texted the ward'}. Read and answer: ${link}`
export const moreAlertsText = (link: string) => `More people texted back. Read and answer: ${link}`
export const wrongWayText = (link: string) =>
  `Your answer didn't go to anyone, because this number only sends you alerts. Answer here: ${link}`

/** "+18015550123" becomes "(801) 555-0123". Anything else is shown as it is. */
export function formatMobile(mobile: string) {
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(mobile)
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : mobile
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Twilio schedules texts from 15 minutes to 35 days ahead. A little inside that, so a slow request still fits. */
const SOONEST = 16 * MINUTE
export const LATEST_REMINDER = 35 * DAY - HOUR

export type Reminder = { reminder: 'day' | 'hour'; sendAt: Date }

/** The reminders that can be scheduled now. The daily job adds the rest as they come into range. */
export function remindersFor(startsAt: Date, now = new Date()): Reminder[] {
  const before = (ms: number) => new Date(startsAt.getTime() - ms)
  const all: Reminder[] = [
    { reminder: 'day', sendAt: before(DAY) },
    { reminder: 'hour', sendAt: before(HOUR) },
  ]
  return all.filter(({ sendAt }) => {
    const wait = sendAt.getTime() - now.getTime()
    return wait >= SOONEST && wait <= LATEST_REMINDER
  })
}
