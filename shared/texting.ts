import { APP_NAME } from './about.ts'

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

/** What leaders call each number's inbox. Only ever shown in the portal. */
export const INBOX_LABELS: Record<NumberGroup, string> = {
  executive_secretary: 'Bishopric',
  ...ORGANIZATION_LABELS,
  ward: 'Ward announcements',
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

/** What a text is about. People can turn each one off. */
export const TEXT_CATEGORIES = [
  'appointments', 'ministering', 'service', 'activities', 'teaching', 'announcements', 'schedule', 'direct',
] as const
export type TextCategory = (typeof TEXT_CATEGORIES)[number]
export const CATEGORY_LABELS: Record<TextCategory, string> = {
  appointments: 'Appointments',
  ministering: 'Ministering',
  service: 'Service',
  activities: 'Activities',
  teaching: 'Teaching and speaking',
  announcements: 'Ward announcements',
  schedule: 'Schedule changes',
  direct: 'Direct messages',
}
export const CATEGORY_NOTES: Partial<Record<TextCategory, string>> = {
  appointments: 'Invitations, confirmations and reminders.',
  ministering: 'Recommended.',
  direct: 'A message a leader writes just to you. They can still answer when you text first.',
}
/** What members are told each number sends. */
export const NUMBER_NOTES: Record<NumberGroup, string> = {
  executive_secretary: 'appointments and interviews with the bishopric',
  elders_quorum: 'ministering, appointments, service and activities',
  relief_society: 'ministering, appointments, service and activities',
  ward: 'activities, announcements and schedule changes',
}

/** The category of a message written before leaders chose one. */
export const usualCategory = (organization: Organization | null, typeId: number | null): TextCategory =>
  typeId !== null ? 'appointments' : organization ? 'activities' : 'announcements'

/**
 * What members agree to on the texts page, saved with each agreement. One box covers all four numbers in one ward.
 * Carriers check this wording, so change it with care.
 */
export const textConsent = (wardName: string) =>
  `I agree to get texts from the ${APP_NAME} for the ${wardName}. They come from four numbers: ${NUMBER_GROUPS.map(
    (g) => `${NUMBER_LABELS[g]} (${NUMBER_NOTES[g]})`,
  ).join(', ')}. Ward leaders write and send some of them. Message frequency varies. Message and data rates may apply. Reply STOP to any of the numbers to stop its texts, or HELP for help. I don’t have to agree to use this site or book an appointment.`

export const ADULT_CONSENT = 'I’m 18 or older, and this is my phone.'

/** Who reads what people text back. Shown wherever someone agrees. */
export const WHO_READS =
  'The bishopric and executive secretaries can read replies to all four numbers. A presidency can read replies to its own. The person who runs this site can too. Please don’t text private details.'

export const NEEDS_MOBILE = 'Enter a US mobile number, like 801-555-0123.'

/** "(801) 555-0123" becomes "+18015550123". Null for anything that isn't clearly one US number. */
export function toMobile(phone: string | null | undefined) {
  const match = /^(?:\+?1)?([2-9]\d{2}[2-9]\d{6})$/.exec((phone ?? '').replace(/[\s().-]/g, ''))
  return match ? `+1${match[1]}` : null
}

export const NO_TEXT_REASONS = {
  no_number: 'No phone number',
  unreadable: 'Phone number can’t be read',
  opted_out: 'Replied STOP',
  no_consent: 'Hasn’t signed up for texts',
  turned_off: 'Turned these texts off',
  /** The real site is in test mode, and this isn't a test number. */
  testing: 'Not a test number',
  /** The site's owner paused texts from this ward, number or leader. */
  paused: 'Texts are paused for now',
} as const
export type NoTextReason = keyof typeof NO_TEXT_REASONS

/** Why we can't text someone, or null if we can. */
export function whyNoText(member: {
  phone: string | null
  mobile: string | null
  /** Whether that phone signed up for this ward's texts. */
  agreed: boolean
  /** Whether their number replied STOP. */
  optedOut: boolean
}): NoTextReason | null {
  if (!member.phone) return 'no_number'
  if (!member.mobile) return 'unreadable'
  if (member.optedOut) return 'opted_out'
  return member.agreed ? null : 'no_consent'
}

/** What someone turned off on the texts page. */
export type TurnedOff = { offGroups: NumberGroup[]; offCategories: TextCategory[] }
/** Whether they turned off this number, or what this text is about. No category means everyone gets it. */
export const isTurnedOff = (off: TurnedOff, group: NumberGroup, category: TextCategory | null) =>
  category !== null && (off.offGroups.includes(group) || off.offCategories.includes(category))

/**
 * Why a leader can't answer a conversation, or null if they can. Someone who left the ward's texts can't be
 * answered. Someone who texted us can be, even if they turned off direct messages. STOP always wins.
 */
export function whyNoReply(thread: { optedOut: boolean; textedUs: boolean; agreed: boolean; turnedOff: boolean }): NoTextReason | null {
  if (thread.optedOut) return 'opted_out'
  if (!thread.agreed) return 'no_consent'
  return thread.turnedOff && !thread.textedUs ? 'turned_off' : null
}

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
  no_consent: 'they left this ward’s texts.',
  turned_off: 'they turned these texts off.',
}

/** Whether trying the same number again would fail the same way. */
export const isBadNumber = (error: string | null) => error !== null && error in BAD_NUMBER

/** Why a text failed, in plain words. Reads after "Not sent: ". */
export const whyNotSent = (error: string | null) =>
  (error && (BAD_NUMBER[error] ?? OTHER_REASONS[error])) || (error ? `something went wrong (${error}).` : 'something went wrong.')

/** The longest message a leader can type. Leaves room for the words added to a first text. */
export const MAX_TEXT = 1200

/** How many texts a leader's message can take, before the words a first text adds. */
export const MAX_SEGMENTS = 3
/** About what one text costs in dollars: Bird's price and the highest carrier fee. Checked December 29, 2026. */
export const COST_PER_TEXT = 0.0085

/** Short, because these are in every text. */
const SHORT_LABELS: Record<NumberGroup, string> = {
  executive_secretary: 'Exec Sec',
  elders_quorum: 'EQ',
  relief_society: 'RS',
  ward: 'Ward',
}
/** "Orchard 7th Ward" isn't followed by another "Ward". */
const named = (smsName: string, group: NumberGroup, label: string) =>
  group === 'ward' && /\bward$/i.test(smsName) ? smsName : `${smsName} ${label}`

/** Who a text is from, like "Orchard 7th EQ". */
export const senderName = (smsName: string, group: NumberGroup) => named(smsName, group, SHORT_LABELS[group])
/** What members save a number as, like "Orchard 7th Elders Quorum". */
export const contactName = (smsName: string, group: NumberGroup) => named(smsName, group, NUMBER_LABELS[group])

export const STOP_LINE = 'Reply STOP to opt out.'
/** How long before a number says how to stop again. */
export const STOP_LINE_DAYS = 30

const PLAIN: [RegExp, string][] = [
  [/[\u2018\u2019\u201a\u2032]/g, "'"],
  [/[\u201c\u201d\u201e\u2033]/g, '"'],
  [/[\u2013\u2014\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/[\u00a0\u202f\u2009]/g, ' '],
]
/** Swaps curly quotes, long dashes and the like for the plain ones that fit in a normal text. */
export const plainPunctuation = (text: string) => PLAIN.reduce((out, [fancy, plain]) => out.replace(fancy, plain), text)

/** "Jane S." from "Jane Smith" or "Smith, Jane". */
export function signature(name: string) {
  const [last, rest] = name.split(',')
  const words = (rest === undefined ? name : `${rest} ${last}`).trim().split(/\s+/)
  return words.length > 1 ? `${words[0]} ${words.at(-1)![0].toUpperCase()}.` : words[0]
}

/** What someone's phone shows, from what a leader or a template says. The page's preview and the demo use this too. */
export function wholeText(
  body: string,
  about: {
    smsName: string
    group: NumberGroup
    /** The first text they get from this number. */
    first: boolean
    /** Whether this number has told them how to stop lately. */
    toldStop: boolean
    /** They're texting back and forth. */
    talking?: boolean
    /** They're in more than one ward, so every text says which. */
    severalWards?: boolean
    /** The leader who wrote it, unless it's a template's own words. */
    author?: string | null
  },
) {
  const { smsName, group, first, toldStop, talking = false, severalWards = false, author } = about
  const from = `${senderName(smsName, group)}: `
  if (talking && !first) return plainPunctuation(severalWards ? from + body : body)
  const message = `${from}${body}${author ? ` - ${signature(author)}` : ''}`
  const ending = first ? ` Save this number as ${contactName(smsName, group)}. ${STOP_LINE}` : toldStop ? '' : ` ${STOP_LINE}`
  return plainPunctuation(message + ending)
}

// Bird's own lists for the United States. It answers these itself, and STOP blocks that number there too.
const STOP_WORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'REVOKE', 'OPTOUT', 'OPT OUT']
const START_WORDS = ['START', 'UNSTOP']

/** Whether a text is one of the words that carriers give a meaning, however it's typed. SETTINGS is our own. */
export function keywordIn(body: string): 'STOP' | 'START' | 'HELP' | 'SETTINGS' | null {
  const word = body.trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ').toUpperCase()
  if (STOP_WORDS.includes(word)) return 'STOP'
  if (START_WORDS.includes(word)) return 'START'
  return word === 'HELP' || word === 'SETTINGS' ? word : null
}

const ASKS_NICELY = '(?:(?:hi|hey|hello|no|please|pls|plz|can you|could you|will you|would you|you can|i want you to|i need you to|just) )*'
const AFTER_ASKING = '(?: (?:please|pls|plz|now|anymore|any more|again|thanks|thank you|ever|ok|okay))*'
const STOP_REQUESTS = [
  '(?:stop|quit) (?:texting|messaging|contacting)(?: me| us| this number)?',
  '(?:stop|quit) (?:sending)(?: me)?(?: these| those| any| all)?(?: more)?(?: texts?| messages?| text messages?)?',
  '(?:stop|end|cancel) (?:the|these|all|all the|all these|my) (?:texts|messages|text messages)',
  '(?:dont|do not|never) (?:text|message|contact)(?: me| this number)?',
  '(?:i )?(?:dont|do not|no longer) want (?:to get |to receive |any |any more |more |these |your )*(?:texts|messages|text messages)(?: from you)?',
  'no more (?:texts|messages|text messages)',
  '(?:take|remove) (?:me|my number|this number)(?: off| from)?(?: of)?(?: (?:this|the|your|all)(?: text| texting)? lists?| texts| these texts)?',
  'unsubscribe (?:me|this number)(?: from (?:this|these|these texts|this list|texts))?',
  '(?:opt me out|i want to opt out|i opt out)',
].join('|')
const STOP_REQUEST = new RegExp(`^${ASKS_NICELY}(?:${STOP_REQUESTS})${AFTER_ASKING}$`)

/**
 * Whether the whole text is someone asking us to stop, in their own words. It has to be all they said, so
 * "don't text me before 9" or "stop by at 7" goes to a leader instead.
 */
export const asksToStop = (body: string) =>
  STOP_REQUEST.test(body.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim())

/** What we answer someone who asked in their own words. Bird answers STOP itself. */
export const stoppedText = (group: NumberGroup) =>
  `${NUMBER_LABELS[group]}: You won't get more texts from this number. Text START here if you want them again.`

export const settingsText = (link: string) => `Choose which ward texts you get: ${link}`

/** For a phone that hasn't signed up. It says nothing about any ward, because anyone could be asking. */
export const strangerText = (link: string) =>
  `${APP_NAME}: Nobody saw your text, because this phone hasn't signed up. To text with your ward, sign up here: ${link}`

/** For someone in more than one ward. */
export const whichWardText = (names: string[]) =>
  `Which ward is this for? Reply with a number. ${names.map((name, i) => `${i + 1}: ${name}`).join(', ')}`
export const choseWardText = (name: string) => `Sent to ${name}. Your texts to this number go there for the next 24 hours.`

export const codeText = (code: string) => `${code} is your ${APP_NAME} code. It works for 10 minutes. We'll never ask you for it.`

/** Once, right after someone signs up. */
export const welcomeText = (smsName: string, link: string) =>
  `${APP_NAME}: You're signed up for texts from ${smsName}: ${NUMBER_GROUPS.map((g) => NUMBER_LABELS[g]).join(', ')}. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to opt out. Choices: ${link}`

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
export const alertsOnText = (smsName: string, group: NumberGroup) =>
  `Reply alerts are on. We'll text you when someone replies. Save this number as ${contactName(smsName, group)}. ${STOP_LINE}`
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

// Keeping texts safe

/** The most texts leaders can send in 24 hours. Reminders and confirmations don't count, so a big list never stops one. */
export const DAY_LIMITS = { leader: 600, ward: 1500 }

/** Why someone reports a text. */
export const REPORT_REASONS = {
  unwanted: 'I didn’t ask for it',
  unkind: 'It was unkind or inappropriate',
  private: 'It shared something private',
  selling: 'It was selling something, or political',
  other: 'Something else',
} as const
export type ReportReason = keyof typeof REPORT_REASONS

/** How a ward's texts went in the last 24 hours. */
export type TextStats = {
  sent: number
  /** How many phones they went to. */
  phones: number
  failed: number
  /** How many people replied STOP or left. */
  stopped: number
}

/** What's unusual about a ward's day. A few of either is normal, so it takes both a number and a share. */
export const spikesIn = ({ sent, phones, failed, stopped }: TextStats) => [
  ...(failed >= 10 && failed >= sent * 0.2 ? (['failed'] as const) : []),
  ...(stopped >= 5 && stopped >= phones * 0.03 ? (['stopped'] as const) : []),
]

/** Tells the site's owner that something needs a look. It never says who, or quotes a text. */
export const ownerText = (about: 'failed' | 'stopped' | 'report', smsName: string, link: string) =>
  `${{
    failed: `Many texts from ${smsName} are failing.`,
    stopped: `Many people stopped texts from ${smsName}.`,
    report: `Someone reported a text from ${smsName}.`,
  }[about]} See: ${link}`
