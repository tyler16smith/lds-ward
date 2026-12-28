/** Who the ward may text, how phone numbers are stored, and what texts say. */

/**
 * What LIVE_SMS_ENABLED allows. See server/sms.ts.
 * on: everyone gets real texts. Only the real site can be in this mode.
 * test: only TEXTING_TEST_NUMBERS get real texts. The real site refuses other numbers and doesn't offer texts
 *   to the public. Anywhere else, other numbers' texts are simulated.
 * simulated: not the real site, and nothing is really sent. Texts are saved.
 * off: the real site, not texting yet. Nobody is offered texts.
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

/** The four numbers every ward shares. Members see these names, so never call one "Bishop" or "Bishopric". */
export const NUMBER_GROUPS = ['executive_secretary', 'elders_quorum', 'relief_society', 'ward'] as const
export type NumberGroup = (typeof NUMBER_GROUPS)[number]
export const NUMBER_LABELS: Record<NumberGroup, string> = {
  executive_secretary: 'Executive Secretary',
  ...ORGANIZATION_LABELS,
  ward: 'Ward',
}

/** The number a group texts from. Null is the bishopric. */
export const numberFor = (organization: Organization | null): NumberGroup => organization ?? 'executive_secretary'
/** A list with a booking link is about meeting with someone. The bishopric's other lists are news for the ward. */
export const numberForList = (organization: Organization | null, typeId: number | null): NumberGroup =>
  organization ?? (typeId === null ? 'ward' : 'executive_secretary')
/** Every number a group's texts can go from. */
export const numbersOf = (organization: Organization | null): NumberGroup[] => (organization ? [organization] : ['executive_secretary', 'ward'])
/** Who reads what comes to a number. */
export const readerOf = (group: NumberGroup): Organization | null => ORGANIZATIONS.find((o) => o === group) ?? null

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
 * Where a text is. Bird's updates can arrive out of order, so a text only moves to a later step:
 * the numbers say which. See moveForward() in server/texting.ts.
 */
export const TEXT_STEPS = {
  /** Saved here, to send later. */
  waiting: 0,
  /** Handed to Bird, or about to be. */
  queued: 0,
  /** We don't know if Bird got it. Never sent again on its own, because it may have gone out. */
  unknown: 0,
  sent: 2,
  delivered: 3,
  failed: 3,
  cancelled: 3,
  /** Nothing was really sent, because texting isn't on here. */
  simulated: 3,
  received: 3,
} as const
export type TextStatus = keyof typeof TEXT_STEPS

/** Bird's word for someone who replied STOP. */
export const OPTED_OUT = 'recipient_opted_out'

const BAD_NUMBER: Record<string, string> = {
  invalid_destination: 'this isn’t a working phone number.',
  landline_unreachable: 'this isn’t a mobile number.',
  blocked_by_recipient: 'their phone blocks our texts.',
  [OPTED_OUT]: 'they replied STOP.',
}
const OTHER_REASONS: Record<string, string> = {
  unreachable: 'their phone was off or had no service.',
  blocked_by_carrier: 'the carrier filtered it as spam.',
  content_rejected: 'the carrier filtered it as spam.',
  sender_unregistered: 'our number isn’t registered with the carriers yet.',
  no_number: 'this group doesn’t have a number yet.',
  insufficient_balance: 'the texting account is out of money.',
  provider_unavailable: 'the phone network was down.',
  busy: 'the texting service was too busy.',
  too_late: 'it waited too long to go out.',
  stopped: 'texting was turned off.',
}

/** Whether trying the same number again would fail the same way. */
export const isBadNumber = (error: string | null) => error !== null && error in BAD_NUMBER

/** Why a text failed, in plain words. Reads after "Not sent: ". */
export const whyNotSent = (error: string | null) =>
  (error && (BAD_NUMBER[error] ?? OTHER_REASONS[error])) || (error ? `something went wrong (${error}).` : 'something went wrong.')

/** The longest message a leader can type. Leaves room for the words added to a first text. */
export const MAX_TEXT = 1200

/** A text starts with who it's from, like "Relief Society: ". */
export const signedText = (group: NumberGroup, body: string) => `${NUMBER_LABELS[group]}: ${body}`

const saveNumber = (wardName: string, group: NumberGroup) =>
  `Please save this number as ${wardName}${group === 'ward' ? '' : ` ${NUMBER_LABELS[group]}`}`

/** The first text someone gets from each number also says which ward this is and how to stop. */
export const firstText = (wardName: string, group: NumberGroup, body: string) =>
  `${signedText(group, body)}\n\n${saveNumber(wardName, group)}, and don't text private details. Reply STOP to opt out.`

// Bird's own lists for the United States. It answers these itself, and STOP blocks that number there too.
const STOP_WORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPTOUT', 'OPT OUT']
const START_WORDS = ['START', 'UNSTOP']

/** Whether a text is one of the words that carriers give a meaning, however it's typed. */
export function keywordIn(body: string): 'STOP' | 'START' | 'HELP' | null {
  const word = body.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ').toUpperCase()
  if (STOP_WORDS.includes(word)) return 'STOP'
  if (START_WORDS.includes(word)) return 'START'
  return word === 'HELP' ? 'HELP' : null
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
export const alertsOnText = (wardName: string, group: NumberGroup) =>
  `Reply alerts are on. We'll text you when someone replies. ${saveNumber(wardName, group)}. Reply STOP to opt out.`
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

/** Any sooner, and it would arrive right after the text about booking. */
const SOONEST = 15 * MINUTE

export type Reminder = { reminder: 'day' | 'hour'; sendAt: Date }

/** The reminders still to come. */
export function remindersFor(startsAt: Date, now = new Date()): Reminder[] {
  const before = (ms: number) => new Date(startsAt.getTime() - ms)
  const all: Reminder[] = [
    { reminder: 'day', sendAt: before(DAY) },
    { reminder: 'hour', sendAt: before(HOUR) },
  ]
  return all.filter(({ sendAt }) => sendAt.getTime() - now.getTime() >= SOONEST)
}
