import { z } from 'zod'
import { AREAS } from './callings.ts'
import { MAX_IMPORT } from './memberImport.ts'
import { FIRST_NAME, LAST_WEEK, LINK, REPEAT_MONTHS, unknownBlanks } from './outreach.ts'
import { ROLES } from './permissions.ts'
import { ANSWER_KINDS, BUILT_IN, MAX_CHOICES, type SurveyAnswer } from './survey.ts'
import { TEMPLATE_KEYS } from './templates.ts'
import { GENDERS, MAX_TEXT, NEEDS_MOBILE, NUMBER_GROUPS, ORGANIZATIONS, REPORT_REASONS, TEXT_CATEGORIES, toMobile, type ReportReason } from './texting.ts'
import { isWardSlug } from './wards.ts'

// What the API accepts. The server validates with these, and the client's types come from them.

const required = (label: string, max = 200) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} is too long.`)

// Blank strings become null. A missing key stays missing, so partial updates
// don't clear columns the caller didn't mention.
const optional = (label: string, max = 200) =>
  z
    .string({ error: `${label} must be text.` })
    .trim()
    .max(max, `${label} is too long.`)
    .nullish()
    .transform((value) => (value === undefined ? undefined : value || null))

const optionalEmail = optional('Email').refine(
  (value) => !value || z.email().safeParse(value).success,
  'Enter a valid email address.',
)

/** A choice someone can leave blank. */
const optionalChoice = <const T extends readonly string[]>(options: T, message: string) =>
  z
    .union([z.enum(options), z.literal('')], { error: message })
    .nullish()
    .transform((value) => (value === undefined ? undefined : value || null) as T[number] | null | undefined)

const gender = optionalChoice(GENDERS, 'Choose man or woman.')

const count = (label: string, max: number) =>
  z
    .number({ error: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(0, `${label} can't be negative.`)
    .max(max, `${label} can't be more than ${max}.`)

const id = (label: string) =>
  z.number({ error: `${label} is required.` }).int().positive(`${label} is required.`).max(2147483647)

const date = z.iso.date('Enter a valid date.')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Enter a valid time.')
const dateTime = (label: string) =>
  z.iso.datetime({ offset: true, error: `Enter a valid ${label} time.` }).transform((v) => new Date(v))

/** Which time, and with whom. No leader means whoever is available. */
const chosenTime = {
  leaderId: id('A leader').nullish(),
  startsAt: dateTime('start'),
}

export const manageInput = z.object(chosenTime)

/** Booking from the link in a text. We already know who they are. */
export const inviteInput = z.object({
  ...chosenTime,
  notes: optional('Notes', 2000),
})

export const bookingInput = z.object({
  ...chosenTime,
  typeId: id('An appointment type'),
  name: required('Name'),
  phone: required('Phone', 40),
  email: optionalEmail,
  notes: optional('Notes', 2000),
})

const usMobile = required('Mobile number', 40).refine((phone) => toMobile(phone), NEEDS_MOBILE)

/** Asking for a code, on the texts page. */
export const phoneInput = z.object({ phone: usMobile })
export const phoneCodeInput = z.object({
  phone: usMobile,
  code: required('Code', 20)
    .transform((code) => code.replace(/\D/g, ''))
    .refine((code) => code.length === 6, 'Enter the 6 digits we texted you.'),
})
/** Agreeing to a ward's texts. The page shows textConsent() beside the box. */
export const textsInput = z.object({
  agreed: z.literal(true, { error: 'Check the box to agree to texts.' }),
  adult: z.literal(true, { error: 'Only people 18 or older can get texts.' }),
  /** Whether it replaces their other wards. */
  moved: z.boolean().default(false),
})
export const textChoicesInput = z.object({
  offGroups: z.array(z.enum(NUMBER_GROUPS)).max(NUMBER_GROUPS.length),
  offCategories: z.array(z.enum(TEXT_CATEGORIES)).max(TEXT_CATEGORIES.length),
})

/** Someone telling us about a text. No text means they couldn't find it. */
export const reportInput = z.object({
  messageId: z.number().int().positive().nullable().default(null),
  reason: z.enum(Object.keys(REPORT_REASONS) as [ReportReason, ...ReportReason[]], { error: 'Choose what was wrong.' }),
  note: optional('What happened', 1000),
})

/** What the site's owner pauses or turns back on. */
export const pauseInput = z.intersection(
  z.object({ paused: z.boolean() }),
  z.discriminatedUnion('what', [
    z.object({ what: z.literal('everything') }),
    z.object({ what: z.literal('number'), group: z.enum(NUMBER_GROUPS) }),
    z.object({ what: z.literal('ward'), wardId: id('Ward') }),
    z.object({ what: z.literal('leader'), wardId: id('Ward'), userId: id('Leader') }),
  ]),
)
export type PauseInput = z.infer<typeof pauseInput>
export const reportDoneInput = z.object({ done: z.boolean() })

const smsName = required('Name in texts', 20)
/** A ward asking to text, or for another name in its texts. */
export const askTextingInput = z.object({ smsName })
/** The site owner's answer. */
export const approveTextingInput = z.object({ texting: z.boolean(), smsName })

export const surveyInput = z.object({
  fullName: required('Full name'),
  phone: optional('Phone', 40),
  email: optionalEmail,
  birthday: optional('Birthday', 40),
  hometown: optional('Hometown'),
  major: optional('Major'),
  yearInSchool: optional('Year in school'),
  about: optional('About you', 5000),
  gender,
})

/** Turning one of the survey's built-in questions on or off. */
export const surveyBuiltInInput = z.object({
  question: z.enum(BUILT_IN, { error: 'Choose a question from the list.' }),
  on: z.boolean(),
})

/** A question a ward adds to its survey. */
export const surveyQuestionInput = z
  .object({
    label: required('Question', 200),
    hint: optional('Help text', 300),
    kind: z.enum(ANSWER_KINDS, { error: 'Choose how people answer.' }),
    choices: z
      .array(required('Each choice', 200))
      .max(MAX_CHOICES, `Use at most ${MAX_CHOICES} choices.`)
      .default([])
      .transform((choices) => [...new Set(choices)]),
    required: z.boolean().default(false),
    sortOrder: z.number({ error: 'Position must be a number.' }).int('Position must be a whole number.').min(-9999).max(9999).default(0),
  })
  .refine(({ kind, choices }) => kind !== 'choice' || choices.length >= 2, 'Add at least two different choices.')
  .transform((question) => (question.kind === 'choice' ? question : { ...question, choices: [] }))

export const photoInput = z.object({
  activity: optional('Activity'),
  submitter: optional('Your name'),
})

export const prayerInput = z.object({ name: required('Name') })
export const rideJoinInput = z.object({ name: required('Name') })
export const dateNightJoinInput = z.object({
  name: required('Name'),
  gender: z.enum(['guy', 'girl'], { error: 'Choose guy or girl.' }),
})

export const dateNightInput = z.object({
  host: required('Host'),
  activity: required('Activity'),
  guySpots: count('Guy spots', 100),
  girlSpots: count('Girl spots', 100),
  meetAt: required('Meet at'),
  pickup: optional('Pickup notes', 1000),
  notes: optional('Notes', 2000),
})

export const rideInput = z.object({
  kind: z.enum(['offer', 'need'], { error: 'Choose whether you are driving or need a ride.' }),
  name: required('Name'),
  destination: required('Destination'),
  whenText: required('When'),
  seats: count('Seats', 100).nullish(),
  notes: optional('Notes', 2000),
})

export const musicalInput = z.object({
  name: required('Name'),
  piece: required('Musical number'),
  preferredDate: optional('Preferred date'),
  notes: optional('Notes', 2000),
})

export const rsvpInput = z.object({
  eventId: id('An event'),
  name: required('Name'),
  attending: z.boolean({ error: 'Choose whether you are attending.' }),
  guests: count('Guests', 100).default(0),
})

export const loginInput = z.object({
  email: required('Email'),
  password: z.string({ error: 'Password is required.' }).min(1, 'Password is required.').max(200),
})

export const settingsInput = z.object({
  wardName: required('Ward name'),
  shortName: required('Short name', 40),
  city: required('City', 100),
  temple: optional('Temple', 100),
  stakeName: required('Stake name'),
  tagline: required('Tagline'),
  sacramentTime: required('Sacrament time'),
  secondHourTime: required('Second hour time'),
  address: required('Address', 500),
  mapsQuery: required('Maps search', 500),
  groupmeUrl: optional('GroupMe URL', 500).refine(
    (value) => !value || z.url({ protocol: /^https?$/ }).safeParse(value).success,
    'Enter a full GroupMe link, starting with https://.',
  ),
  welcomeLetter: required('Welcome letter', 20000),
  semester: required('Semester', 60),
})

export const eventInput = z.object({
  date,
  startTime: time.nullish(),
  endTime: time.nullish(),
  title: required('Title', 300),
  location: optional('Location', 300),
  description: optional('Description', 5000),
  organization: optional('Organization'),
  locationPrivate: z.boolean().optional(),
})

/** A calling and who holds it. With no name and no member, it's vacant. */
export const leaderInput = z.object({
  name: optional('Name'),
  /** A member's name comes from the member list, whatever is sent as the name. */
  memberId: id('The member').nullish(),
  calling: required('Calling'),
  area: z.enum(AREAS, { error: 'Choose an area from the list.' }).optional(),
  listed: z.boolean().optional(),
  since: z
    .union([date, z.literal('')])
    .nullish()
    .transform((value) => (value === undefined ? undefined : value || null)),
  phone: optional('Phone', 40),
  email: optionalEmail,
  bio: optional('Bio', 5000),
  sortOrder: z.number().int().optional(),
  featured: z.boolean().optional(),
  contactPublic: z.boolean().optional(),
  organization: optionalChoice(ORGANIZATIONS, 'Choose Elders Quorum or Relief Society.'),
})

export const announcementInput = z.object({
  body: required('Announcement', 5000),
  isNew: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
})

/** A leader moves an appointment to any time, even outside the hours members can pick from. */
const portalTime = { leaderId: id('A leader'), startsAt: dateTime('start') }

export const portalMoveInput = z.object({
  ...portalTime,
  /** Whether to text them the new time. Only people who signed up for texts get one. */
  notify: z.boolean().default(true),
})

export const portalBookingInput = z.object({
  ...portalTime,
  typeId: id('An appointment type'),
  name: required('Name'),
  phone: required('Phone', 40),
  email: optionalEmail,
})

const message = z
  .string({ error: 'Write a message first.' })
  .trim()
  .min(1, 'Write a message first.')
  .max(MAX_TEXT, `Keep it under ${MAX_TEXT} characters.`)

export const replyInput = z.object({ body: message })

const listMessage = {
  /** Can have {first name} and {link}, and {date} and {time} if there's an event. server/writing.ts checks the rest. */
  body: message.refine((body) => unknownBlanks(body).length === 0, {
    error: ({ input }) => `We can’t fill in ${unknownBlanks(String(input)).join(', ')}. Use ${FIRST_NAME} or ${LINK}.`,
  }),
  /** The one it started from, even if a leader changed it. */
  template: z.enum(TEMPLATE_KEYS).nullish(),
  /** What it's about, which people can turn off. A template's own words already say. */
  category: z.enum(TEXT_CATEGORIES).exclude(['direct']).nullish(),
  /** What the link opens: a page to book this, */
  typeId: id('An appointment type').nullish(),
  /** or this event on the calendar, */
  eventId: id('An event').nullish(),
  /** or this day on it. */
  date: date.nullish(),
}

export const listTestInput = z.object({ ...listMessage, memberId: id('Who gets the test') })

const repeatSettings = {
  months: z.literal(REPEAT_MONTHS, { error: 'Choose how often to repeat it.' }),
  /** Later ones are counted from here. */
  nextOn: date,
  /** Repeats on the first (1) to last (5) of the date's weekday in the month. Null is the same day of the month. */
  week: z.number().int().min(1).max(LAST_WEEK).nullable(),
  audience: required('Who it’s for', 500),
  who: z.union([z.enum(['all', 'picked', ...GENDERS, ...ORGANIZATIONS]), z.string().regex(/^group:\d{1,9}$/)], {
    error: 'Choose who to text.',
  }),
  changed: z.array(id('A member')).max(1000, 'That’s too many people for one list.'),
  notBooked: id('An appointment type').nullable(),
  withinDays: z.number().int().min(0).max(3650, 'Choose a date in the last ten years.'),
}

export const listInput = z
  .object({
    ...listMessage,
    requestKey: z.uuid('Reload the page and try again.'),
    audience: required('Who it’s for', 500),
    memberIds: z
      .array(id('A member'), { error: 'Choose who to text.' })
      .min(1, 'Choose who to text.')
      .max(1000, 'That’s too many people for one list.'),
    /** Sends it again every few months, to whoever this rule fits by then. */
    repeat: z.object(repeatSettings).nullish(),
  })

/** The date being skipped, so pressing Skip twice doesn't skip two. */
export const skipInput = z.object({ nextOn: date })

/** `was` is the next date the page showed, so a change can't undo one that just went out. */
export const repeatInput = z
  .object({ ...listMessage, ...repeatSettings, was: date })
  .refine((repeat) => repeat.who !== 'picked' || repeat.changed.length > 0, 'Choose who to text.')

export const readInput = z.object({ lastMessageId: id('The last message') })

/** Where to text a leader when someone replies. */
export const alertsInput = z.object({
  phone: required('Your mobile number', 40).refine((phone) => toMobile(phone) !== null, 'Enter a US mobile number, like 801-555-0123.'),
  agreed: z.literal(true, { error: 'Check the box to agree to texts.' }),
  backup: z.boolean(),
})

/** Which inbox to mark as read. All of them if it's left out. */
export const readAllInput = z.object({ group: z.enum(NUMBER_GROUPS).optional() })

/** Null means nobody is looking after it. */
export const assignInput = z.object({ userId: id('A leader').nullable() })

/** The newest text the leader could see, so one that arrives meanwhile still opens it again. Null opens it. */
export const doneInput = z.object({ doneTo: z.number().int().min(0).max(2_147_483_647).nullable() })

/** Null takes the member off, for a conversation tied to the wrong person. */
export const linkInput = z.object({ memberId: id('A member').nullable() })

const endsLater = (span: { starts?: string | null; ends?: string | null }) =>
  !span.starts || !span.ends || span.ends > span.starts
const END_FIRST = 'The end time must be after the start time.'

export const leaderHoursInput = z.object({
  takesAppointments: z.boolean({ error: 'Choose whether they take appointments.' }),
  breakMinutes: count('The break', 60),
  hours: z
    .array(z.object({ weekday: count('The day', 6), starts: time, ends: time }).refine(endsLater, END_FIRST))
    .max(50, 'That’s too many sets of hours.'),
})

export const dateChangeInput = z
  .object({
    date,
    kind: z.enum(['closed', 'extra'], { error: 'Choose closed or extra hours.' }),
    starts: time.nullish(),
    ends: time.nullish(),
  })
  .refine((change) => Boolean(change.starts) === Boolean(change.ends), 'Enter both a start and an end time.')
  .refine((change) => change.kind === 'closed' || change.starts, 'Enter the extra hours.')
  .refine(endsLater, END_FIRST)

export const appointmentTypeInput = z.object({
  name: required('Name'),
  description: optional('Description', 1000),
  minutes: count('Length', 240).min(5, 'Appointments must be at least 5 minutes.'),
  listed: z.boolean({ error: 'Choose whether it’s listed.' }),
  leaderIds: z.array(id('A leader')).max(50),
})

export const sacramentInput = z.object({
  date,
  presiding: optional('Presiding'),
  conducting: optional('Conducting'),
  chorister: optional('Chorister'),
  organist: optional('Organist'),
  openingHymn: optional('Opening hymn'),
  invocation: optional('Invocation'),
  sacramentHymn: optional('Sacrament hymn'),
  speakers: optional('Speakers', 2000),
  closingHymn: optional('Closing hymn'),
  benediction: optional('Benediction'),
  announcements: optional('Announcements', 5000),
  published: z.boolean().optional(),
})

export const memberInput = z.object({
  name: required('Name'),
  phone: optional('Phone', 40),
  email: optionalEmail,
  birthday: optional('Birthday', 40),
  gender,
  organization: optionalChoice(ORGANIZATIONS, 'Choose Elders Quorum or Relief Society.'),
})

/** People from a CSV. */
export const memberImportInput = z.object({
  members: z
    .array(
      memberInput.extend({
        calling: optional('Calling'),
        /** Members a leader looked at and said are someone else. Anyone else who matches is skipped. */
        notTheSameAs: z.array(id('A member')).max(MAX_IMPORT).optional(),
      }),
      { error: 'Choose who to import.' },
    )
    .min(1, 'Choose who to import.')
    .max(MAX_IMPORT, `Import up to ${MAX_IMPORT} people at a time.`),
})

export const heGroupInput = z.object({
  name: required('Name'),
  semester: required('Semester'),
  leaders: optional('Leaders', 1000),
})

export const heGroupMemberInput = z.object({
  name: required('Name'),
  apartment: optional('Apartment'),
  isLeader: z.boolean().optional(),
})

export const rsvpEventInput = z.object({
  title: required('Title'),
  details: optional('Details', 2000),
  open: z.boolean().optional(),
})

const newPassword = z
  .string({ error: 'Password is required.' })
  .min(12, 'Use a password of at least 12 characters.')
  // bcrypt ignores everything after 72 bytes.
  .refine((value) => new TextEncoder().encode(value).length <= 72, 'That password is too long.')

export const passwordInput = z.object({
  currentPassword: z.string({ error: 'Enter your current password.' }).min(1, 'Enter your current password.').max(200),
  newPassword,
})

const email = z.email('Enter a valid email address.').max(200).transform((value) => value.toLowerCase())
const linkSecret = z.string().max(100)

export const passwordLinkInput = z.object({ email })
export const openLinkInput = z.object({ token: linkSecret })
export const choosePasswordInput = z.object({ token: linkSecret, password: newPassword })

const role = z.enum(ROLES, { error: 'Choose a role.' })

export const accountInput = z.object({
  name: required('Name'),
  email,
  role,
  leaderId: id('A leader').nullish(),
})

/** A ward signing itself up. The rest of its settings start out as something sensible, and it can change them all. */
export const newWardInput = z.object({
  slug: z
    .string({ error: 'Choose a web address.' })
    .trim()
    .refine(isWardSlug, 'Use lowercase words and numbers with a hyphen between them for the web address, like “provo-ysa-172”.'),
  wardName: required('Ward name'),
  stakeName: required('Stake name'),
  city: required('City', 100),
  address: required('Where you meet', 500),
  sacramentTime: time,
  name: required('Your name'),
  email: z.email('Enter a valid email address.').max(200).transform((value) => value.toLowerCase()),
  password: newPassword,
  approved: z.literal(true, { error: 'Ask your bishop first, then check the box.' }),
})

export const accountUpdateInput = z.object({
  name: required('Name'),
  role,
  leaderId: id('A leader').nullish(),
})

/** What someone sent. `answers` are to the questions their ward added, and surveys from before that have none. */
export type SurveyPayload = z.output<typeof surveyInput> & { answers?: SurveyAnswer[] }
