import type { z } from 'zod'
import type * as tables from '../server/schema.ts'
import type { GoogleMode } from './calendars.ts'
import type * as inputs from './inputs.ts'
import type { Person, Result, SkipReason } from './outreach.ts'
import type { Role } from './permissions.ts'
import type { BuiltIn } from './survey.ts'
import type { OpenTime } from './schedule.ts'
import type { NoTextReason, NumberGroup, ReportReason, TextingMode, TextStats, TurnedOff } from './texting.ts'

/**
 * Every API endpoint: what it takes and what it returns.
 *
 * The server registers routes against this (server/route.ts) and the client calls
 * them through it (src/lib/api.ts), so a mismatch on either side fails the build.
 * Only types live here. Dates are Date objects on the server and strings in the browser.
 */

type Row<T extends { $inferSelect: unknown }> = Omit<T['$inferSelect'], 'wardId'>
type Input<T extends z.ZodType> = z.input<T>
type Ok = { ok: true }

export type Settings = Row<typeof tables.settings>
/** A ward's settings, its address now, and whether it can text people at all. */
export type Site = Settings & { slug: string; texting: boolean }
export type Leader = Row<typeof tables.leaders>
/** What the public sees. Phone and email are empty unless the leader agreed to show them. */
export type PublicLeader = Pick<Leader, 'id' | 'name' | 'calling' | 'phone' | 'email' | 'bio' | 'sortOrder' | 'featured' | 'contactPublic'>
export type Announcement = Row<typeof tables.announcements>
export type WardEvent = Row<typeof tables.events>
export type AppointmentType = Row<typeof tables.appointmentTypes>
export type AppointmentSlot = Row<typeof tables.appointmentSlots>
export type SacramentProgram = Row<typeof tables.sacramentPrograms>
export type Member = Omit<Row<typeof tables.members>, 'calling' | 'textConsentAt' | 'textConsentSource' | 'textConsentBy'>
export type Survey = Row<typeof tables.surveyResponses>
export type SurveyQuestion = Row<typeof tables.surveyQuestions>
/** What a ward's survey asks: the built-in questions it turned off, and its own, in order. */
export type SurveyForm = { off: BuiltIn[]; questions: SurveyQuestion[] }
export type PrayerRequest = Row<typeof tables.prayerRequests>
export type Photo = Row<typeof tables.photos>
export type HeGroup = Row<typeof tables.heGroups>
export type HeGroupMember = Row<typeof tables.heGroupMembers>
export type MusicalSignup = Row<typeof tables.musicalSignups>
export type RsvpEvent = Row<typeof tables.rsvpEvents>
export type RsvpResponse = Row<typeof tables.rsvpResponses>

type DateNightRow = Omit<Row<typeof tables.dateNights>, 'manageToken'>
type RideRow = Omit<Row<typeof tables.rides>, 'manageToken'>

export type DateNight = DateNightRow & { guysJoined: number; girlsJoined: number; joined: number }
export type Ride = RideRow & { joined: number }
export type HeGroupWithMembers = HeGroup & { members: HeGroupMember[] }

export type Booking = Pick<
  Row<typeof tables.appointments>,
  | 'id'
  | 'leaderId'
  | 'leaderName'
  | 'startsAt'
  | 'endsAt'
  | 'status'
  | 'name'
  | 'phone'
  | 'email'
  // Always null for a role that can't read notes. hasNotes still says there is one.
  | 'notes'
  | 'textsOk'
> & {
  typeName: string | null
  hasNotes: boolean
}

/** One conversation in the inbox. */
export type TextThread = {
  id: number
  mobile: string
  memberId: number | null
  /** The member's name, or "Sam or Alex" when they share a phone. Null for a number we don't know. */
  name: string | null
  /** Which of our numbers they text here. */
  group: NumberGroup
  /** Who is looking after it. */
  assigned: string | null
  /** Whether that's whoever is asking. */
  mine: boolean
  /** A leader marked it done, and they haven't texted since. */
  done: boolean
  unread: boolean
  last: Pick<TextMessage, 'body' | 'pictures' | 'direction' | 'status'> & { at: Date }
}

export type TextMessage = Pick<
  Row<typeof tables.textMessages>,
  'id' | 'direction' | 'body' | 'pictures' | 'kind' | 'status' | 'error' | 'sendAt' | 'createdAt'
> & { authorName: string | null }

/** A picture or video someone texted. "other" is anything a browser can't show, like a contact card. */
export type TextMedia = { file: string; kind: 'image' | 'video' | 'other' }

/** A list someone texted, and how it's going. */
export type OutreachSummary = Pick<
  Row<typeof tables.outreach>,
  'id' | 'body' | 'typeId' | 'page' | 'category' | 'template' | 'edited' | 'linksOff' | 'audience' | 'createdAt'
> & {
  typeName: string | null
  authorName: string | null
  /** It went out by itself, and still repeats. */
  automatic: boolean
}

/** A list that goes out again every few months. */
export type RepeatSummary = Pick<Row<typeof tables.outreachRepeats>, 'id' | 'body' | 'template' | 'audience' | 'months' | 'week' | 'startsOn' | 'nextOn'> & {
  typeName: string | null
  typeSlug: string | null
  authorName: string | null
  /** When it goes out if the next one is skipped. */
  afterNext: string
  /** How many would get it today. */
  people: number
}

/** Who can be texted, and about what. */
export type OutreachDirectory = {
  mode: TextingMode
  /** What texts call the ward. */
  smsName: string
  /** Who a message a leader wrote is signed by. Null if they were released. */
  author: string | null
  /** Whether leaders can write their own words, or only send the ready-made ones. */
  freeform: boolean
  /** The start of every link. The rest is `tokenLength` characters. */
  linkStart: string
  tokenLength: number
  people: Person[]
  types: Pick<AppointmentType, 'id' | 'slug' | 'name'>[]
  /** From today on. */
  events: Pick<Row<typeof tables.events>, 'id' | 'title' | 'date' | 'startTime'>[]
  groups: {
    id: number
    name: string
    memberIds: number[]
    /** People in the group we couldn't match to one member. */
    unmatched: string[]
  }[]
}

/** One person on a list. */
export type Recipient = Result & {
  id: number
  memberId: number
  name: string
  /** Why they were left out, when `outcome` is "skipped". */
  skipReason: SkipReason | null
  error: string | null
  /** Nothing was really sent, because texting isn't on here. */
  simulated: boolean
  threadId: number | null
}

/**
 * `texted` is only true when this browser has shown that the phone is theirs. Otherwise the answer would tell
 * anyone whether a number they typed gets the ward's texts.
 */
type BookedResult = { manageToken: string; leaderName: string; startsAt: Date; texted: boolean }

/** A phone someone entered a code for, and what it gets from this ward. */
export type TextsMe = TurnedOff & {
  phone: string
  signedUp: boolean
  /** Their other wards, by the names texts use. */
  otherWards: string[]
  /** Numbers they replied STOP to. Only texting START to one brings it back. */
  stopped: { group: NumberGroup; number: string | null }[]
  /** Whether there are numbers to save. */
  contacts: boolean
  /** This ward's latest texts to them, to report one. Never the words, in case the phone has a new owner. */
  recent: { id: number; group: NumberGroup; at: Date }[]
}

type LeaderSummary = Pick<Leader, 'id' | 'name' | 'calling'>
type TypeWithLeaders = AppointmentType & { leaderIds: number[] }

export type SessionUser = Account & {
  /** The ward their account is for. */
  wardId: number
  /** That ward's address, like "provo-ysa-172". */
  ward: string
  /** Whether that ward can text at all. */
  texting: boolean
}
export type Account = {
  id: number
  email: string
  name: string
  role: Role
  mustChangePassword: boolean
  /** The leader this person is, if they're one of the ward's leaders. */
  leaderId: number | null
  /** When their calling ended. They can't sign in. */
  releasedAt: Date | null
}
/** `mustChangePassword` also means they haven't signed in to an account someone made for them. */
type ListedAccount = Account & { invitedAt: Date | null }

type Endpoint = { body?: unknown; query?: Record<string, string>; res: unknown }
type Contract<T extends Record<`${'GET' | 'POST' | 'PUT' | 'DELETE'} /api/${string}`, Endpoint>> = T

export type Api = Contract<{
  // Public
  'GET /api/health': { res: Ok }
  // The wards on the front page, for someone looking for theirs.
  'GET /api/wards': { res: { slug: string; name: string; stake: string; city: string }[] }
  // A ward signing itself up. Also signs in the person who did it.
  'POST /api/wards': { body: Omit<Input<typeof inputs.newWardInput>, 'approved'> & { approved: boolean }; res: { user: SessionUser } }
  'GET /api/site': { res: Site }
  'GET /api/home': {
    res: {
      settings: Settings
      leaders: PublicLeader[]
      announcements: Announcement[]
      events: WardEvent[]
      appointmentTypes: AppointmentType[]
    }
  }
  'GET /api/events': { res: WardEvent[] }
  'GET /api/leaders': { res: PublicLeader[] }
  'GET /api/sacrament': { res: SacramentProgram | null }
  'GET /api/appointments/slots': {
    query: { type: string }
    res: {
      types: AppointmentType[]
      type: AppointmentType | null
      leaders: LeaderSummary[]
      times: OpenTime[]
      /** Whether people can sign up for confirmations and reminders by text. */
      texts: boolean
    }
  }
  'POST /api/appointments/book': {
    body: Input<typeof inputs.bookingInput>
    res: BookedResult
  }
  // The token stands in for an account, so these show nothing about who booked.
  'GET /api/appointments/manage/:token': {
    res: Pick<Row<typeof tables.appointments>, 'leaderName' | 'startsAt' | 'endsAt' | 'status'> & {
      typeName: string | null
      typeSlug: string | null
    }
  }
  'PUT /api/appointments/manage/:token': { body: Input<typeof inputs.manageInput>; res: Ok }
  'DELETE /api/appointments/manage/:token': { res: Ok }
  // The link in a text from a list. It shows a first name and nothing else about the member.
  'GET /api/invite/:token': {
    res: { firstName: string; type: Pick<AppointmentType, 'slug' | 'name' | 'description' | 'minutes'>; booked: boolean }
  }
  'POST /api/invite/:token': { body: Input<typeof inputs.inviteInput>; res: BookedResult }
  // The texts page. These go by a cookie that entering the code sets.
  'GET /api/texts': { res: { mode: TextingMode; me: TextsMe | null } }
  /** `code` is only on a developer's own computer, where nothing is really texted. */
  'POST /api/texts/code': { body: Input<typeof inputs.phoneInput>; res: { code: string | null } }
  'POST /api/texts/verify': { body: Input<typeof inputs.phoneCodeInput>; res: Ok }
  'POST /api/texts/agree': { body: Input<typeof inputs.textsInput>; res: Ok }
  'PUT /api/texts': { body: Input<typeof inputs.textChoicesInput>; res: Ok }
  /** Every number, in every ward. */
  'POST /api/texts/stop': { res: Ok }
  /** This ward only. */
  'POST /api/texts/leave': { res: Ok }
  /** Tells the site's owner about a text. The ward's leaders don't hear of it. */
  'POST /api/texts/report': { body: Input<typeof inputs.reportInput>; res: Ok }
  /** Forgets the phone in this browser. */
  'POST /api/texts/signout': { res: Ok }
  /** Never anyone's answers. Leaders use it too, to change the questions. */
  'GET /api/survey': { res: SurveyForm }
  'POST /api/survey': { body: FormData; res: Ok }
  'POST /api/prayer': { body: Input<typeof inputs.prayerInput>; res: Ok }
  'GET /api/datenight': { res: DateNight[] }
  'POST /api/datenight': { body: Input<typeof inputs.dateNightInput>; res: { id: number; manageToken: string } }
  'POST /api/datenight/:id/join': { body: Input<typeof inputs.dateNightJoinInput>; res: Ok }
  'DELETE /api/datenight/:id': { query: { token: string }; res: Ok }
  'GET /api/photos': { res: Photo[] }
  'POST /api/photos': { body: FormData; res: { ok: true; pending: boolean } }
  'GET /api/rides': { res: Ride[] }
  'POST /api/rides': { body: Input<typeof inputs.rideInput>; res: { id: number; manageToken: string } }
  'POST /api/rides/:id/join': { body: Input<typeof inputs.rideJoinInput>; res: Ok }
  'DELETE /api/rides/:id': { query: { token: string }; res: Ok }
  'GET /api/hegroups': { res: HeGroupWithMembers[] }
  'POST /api/musical': { body: Input<typeof inputs.musicalInput>; res: Ok }
  'GET /api/rsvp': { res: RsvpEvent[] }
  'POST /api/rsvp': { body: Input<typeof inputs.rsvpInput>; res: Ok }

  // Signing in
  'POST /api/portal/login': { body: Input<typeof inputs.loginInput>; res: { user: SessionUser } }
  'POST /api/portal/logout': { res: Ok }
  /** `ward` is the page's ward. It only matters to the site's owner, who can work in any of them. */
  'GET /api/portal/me': { query: { ward?: string }; res: { user: SessionUser | null; googleSignIn: boolean; emailLinks: boolean } }
  /** Emails a link to choose a password. Answers the same whether or not the email has an account. */
  'POST /api/portal/link': { body: Input<typeof inputs.passwordLinkInput>; res: Ok }
  /** Whose link it is. A POST, so its secret is never in an address. */
  'POST /api/portal/link/check': { body: Input<typeof inputs.openLinkInput>; res: { email: string; isNew: boolean } }
  'POST /api/portal/link/password': { body: Input<typeof inputs.choosePasswordInput>; res: { user: SessionUser } }
  'POST /api/portal/password': { body: Input<typeof inputs.passwordInput>; res: Ok }

  // Leaders only
  'GET /api/birthdays': { res: Pick<Member, 'id' | 'name' | 'birthday'>[] }
  'GET /api/flashcards': { res: { id: number; name: string; photoUrl: string }[] }

  'GET /api/portal/accounts': { res: ListedAccount[] }
  'POST /api/portal/accounts': { body: Input<typeof inputs.accountInput>; res: Account }
  'PUT /api/portal/accounts/:id': { body: Partial<Input<typeof inputs.accountUpdateInput>>; res: Ok }
  'DELETE /api/portal/accounts/:id': { res: Ok }
  /** Emails them a link to set up their account. */
  'POST /api/portal/accounts/:id/invite': { res: Ok }
  /** Lets someone who was released sign in again. */
  'POST /api/portal/accounts/:id/restore': { res: Ok }

  'GET /api/portal/announcements': { res: Announcement[] }
  'POST /api/portal/announcements': { body: Input<typeof inputs.announcementInput>; res: Announcement }
  'PUT /api/portal/announcements/:id': { body: Partial<Input<typeof inputs.announcementInput>>; res: Ok }
  'DELETE /api/portal/announcements/:id': { res: Ok }

  'GET /api/portal/appointments': {
    res: {
      bookings: Booking[]
      types: TypeWithLeaders[]
      leaders: LeaderSummary[]
      texts: boolean
      /** When leaders are busy on their own calendars. Never what they're doing. */
      away: { leaderId: number; startsAt: Date; endsAt: Date }[]
      /** Leaders whose Google Calendar has to be connected again. */
      disconnected: string[]
    }
  }
  'POST /api/portal/appointments': { body: Input<typeof inputs.portalBookingInput>; res: Ok }
  'PUT /api/portal/appointments/:id': { body: Input<typeof inputs.portalMoveInput>; res: Ok }
  'DELETE /api/portal/appointments/:id': { query: { notify: 'yes' | 'no' }; res: Ok }

  // The signed-in person's own calendar, and nobody else's.
  'GET /api/portal/my-calendar': {
    res: {
      /** Null until a bishopric member says which leader this account belongs to. */
      leader: LeaderSummary | null
      mode: GoogleMode
      google: {
        email: string | null
        /** A stand-in, not a real Google account. */
        simulated: boolean
        /** Google stopped letting us in, so they have to connect again. */
        revoked: boolean
        busyReadAt: Date | null
        /** Changes that haven't reached Google yet. */
        waiting: number
      } | null
      feed: Pick<Row<typeof tables.calendarFeeds>, 'createdAt' | 'lastReadAt'> | null
    }
  }
  /** Where to send the browser to agree. Null when the stand-in was connected instead. */
  'POST /api/portal/my-calendar/google': { res: { url: string | null } }
  /** `removed` is whether our calendar is gone from their Google account too. */
  'DELETE /api/portal/my-calendar/google': { res: { removed: boolean } }
  'POST /api/portal/my-calendar/sync': { res: Ok }
  /** The only time the link is shown. Making one turns off the last. */
  'POST /api/portal/my-calendar/feed': { res: { url: string } }
  'DELETE /api/portal/my-calendar/feed': { res: Ok }

  // The signed-in person's own alerts, texted to them when someone replies.
  'GET /api/portal/my-alerts': {
    res: {
      mode: TextingMode
      mobile: string | null
      on: boolean
      /** They replied STOP, so nothing reaches them until they text START. */
      stopped: boolean
      backup: boolean
      /** Who gets their group's unclaimed alerts now, if it's someone else. */
      otherBackup: string | null
    }
  }
  'PUT /api/portal/my-alerts': { body: Input<typeof inputs.alertsInput>; res: Ok }
  'DELETE /api/portal/my-alerts': { res: Ok }

  'GET /api/portal/messages': { res: { mode: TextingMode; threads: TextThread[] } }
  'POST /api/portal/messages/read': { body: Input<typeof inputs.readAllInput>; res: Ok }
  'GET /api/portal/messages/:id': {
    res: Pick<TextThread, 'id' | 'mobile' | 'memberId' | 'name' | 'group' | 'done'> & {
      assignedTo: number | null
      /** Who could look after it. */
      leaders: { id: number; name: string }[]
      /** Who the number is linked to. The apartment comes from their home evening group. */
      member: (Pick<Member, 'phone' | 'mobile' | 'email' | 'organization'> & { apartment: string | null; callings: string[] }) | null
      messages: TextMessage[]
      /** Whether leaders can write their own words right now. */
      freeform: boolean
      /** Why nobody can answer, or null if they can. */
      blocked: NoTextReason | null
    }
  }
  'POST /api/portal/messages/:id': { body: Input<typeof inputs.replyInput>; res: Ok }
  'POST /api/portal/messages/:id/read': { body: Input<typeof inputs.readInput>; res: Ok }
  'PUT /api/portal/messages/:id/assign': { body: Input<typeof inputs.assignInput>; res: Ok }
  'PUT /api/portal/messages/:id/done': { body: Input<typeof inputs.doneInput>; res: Ok }
  /** What came with one text. The :id is the text's, not the conversation's. */
  'GET /api/portal/texts/:id/media': { res: TextMedia[] }
  /** The picture or video itself, for the page to show. mediaUrl() makes the address. */
  'GET /api/portal/texts/:id/media/file': { query: { file: string }; res: globalThis.Response }
  'PUT /api/portal/messages/:id/member': { body: Input<typeof inputs.linkInput>; res: Ok }

  'GET /api/portal/outreach': {
    res: {
      mode: TextingMode
      lists: (OutreachSummary & { people: number; waiting: number; booked: number })[]
      repeats: RepeatSummary[]
    }
  }
  'GET /api/portal/outreach/people': { res: OutreachDirectory }
  'GET /api/portal/outreach/:id': { res: OutreachSummary & { mode: TextingMode; recipients: Recipient[] } }
  // The same requestKey gives back the same list, so sending twice can't text people twice.
  'POST /api/portal/outreach': { body: Input<typeof inputs.listInput>; res: { id: number } }
  'POST /api/portal/outreach/test': { body: Input<typeof inputs.listTestInput>; res: Ok }
  /** Texts the next few people. The page calls it until nobody is waiting. */
  'POST /api/portal/outreach/:id/continue': {
    res: {
      waiting: number
      /** Bird isn't taking texts, so we stopped before going through the whole list. */
      trouble: boolean
    }
  }
  'POST /api/portal/outreach/:id/stop': { res: Ok }
  /** Turns off its booking links. */
  'DELETE /api/portal/outreach/:id/links': { res: Ok }
  'POST /api/portal/outreach/repeats/:id/skip': { body: Input<typeof inputs.skipInput>; res: Ok }
  /** Everything about it that can be changed. The directory is that of whoever it goes out for, which may not be the reader. */
  'GET /api/portal/outreach/repeats/:id': {
    res: {
      repeat: Pick<Row<typeof tables.outreachRepeats>, 
        'id' | 'body' | 'typeId' | 'page' | 'category' | 'template' | 'edited' | 'rule' | 'months' | 'week' | 'startsOn' | 'nextOn' | 'organization'
      >
      directory: OutreachDirectory
    }
  }
  /** Changes it from the next one on. */
  'PUT /api/portal/outreach/repeats/:id': { body: Input<typeof inputs.repeatInput>; res: Ok }
  /** Stops repeating it. Lists it already sent stay. */
  'DELETE /api/portal/outreach/repeats/:id': { res: Ok }

  'GET /api/portal/schedules': {
    res: {
      leaders: (LeaderSummary &
        Pick<Leader, 'takesAppointments' | 'breakMinutes'> & {
          hours: Row<typeof tables.leaderHours>[]
          changes: Row<typeof tables.leaderDateChanges>[]
        })[]
      types: TypeWithLeaders[]
      /** Open times from before leaders had hours, for someone to enter again. */
      oldTimes: AppointmentSlot[]
    }
  }
  'PUT /api/portal/schedules/:id': { body: Input<typeof inputs.leaderHoursInput>; res: Ok }
  'POST /api/portal/schedules/:id/changes': { body: Input<typeof inputs.dateChangeInput>; res: Ok }
  'DELETE /api/portal/schedule-changes/:id': { res: Ok }
  'DELETE /api/portal/old-times/:id': { res: Ok }
  'POST /api/portal/appointment-types': { body: Input<typeof inputs.appointmentTypeInput>; res: Ok }
  'PUT /api/portal/appointment-types/:id': { body: Input<typeof inputs.appointmentTypeInput>; res: Ok }

  'GET /api/portal/events': { res: WardEvent[] }
  'POST /api/portal/events': { body: Input<typeof inputs.eventInput>; res: WardEvent }
  'PUT /api/portal/events/:id': { body: Partial<Input<typeof inputs.eventInput>>; res: Ok }
  'DELETE /api/portal/events/:id': { res: Ok }

  // Every calling in the ward, with who holds it.
  'GET /api/portal/leaders': { res: Leader[] }
  'POST /api/portal/leaders': { body: Input<typeof inputs.leaderInput>; res: Leader }
  'PUT /api/portal/leaders/:id': { body: Partial<Input<typeof inputs.leaderInput>>; res: Ok }
  'DELETE /api/portal/leaders/:id': { res: Ok }
  /** Leaves the calling vacant, as a new row with a new id. */
  'POST /api/portal/leaders/:id/release': { res: Ok }

  /** `agreed` is whether their phone signed up for texts, and `optedOut` whether it replied STOP to the number appointments come from. */
  'GET /api/portal/members': { res: (Member & { callings: string[]; agreed: boolean; optedOut: boolean })[] }
  'POST /api/portal/members': { body: Input<typeof inputs.memberInput>; res: Member }
  // Adds everyone who isn't already a member, all together or not at all.
  'POST /api/portal/members/import': {
    body: Input<typeof inputs.memberImportInput>
    res: { added: number; skipped: number }
  }
  'PUT /api/portal/members/:id': { body: Partial<Input<typeof inputs.memberInput>>; res: Ok }
  'DELETE /api/portal/members/:id': { res: Ok }
  /** Turns a built-in question on or off. */
  'PUT /api/portal/survey': { body: Input<typeof inputs.surveyBuiltInInput>; res: Ok }
  'POST /api/portal/survey/questions': { body: Input<typeof inputs.surveyQuestionInput>; res: Ok }
  'PUT /api/portal/survey/questions/:id': { body: Input<typeof inputs.surveyQuestionInput>; res: Ok }
  'DELETE /api/portal/survey/questions/:id': { res: Ok }
  'GET /api/portal/surveys': { res: Survey[] }
  'POST /api/portal/surveys/:id/add': { res: Ok }
  'DELETE /api/portal/surveys/:id': { res: Ok }

  'GET /api/portal/hegroups': { res: HeGroupWithMembers[] }
  'POST /api/portal/hegroups': { body: Input<typeof inputs.heGroupInput>; res: HeGroup }
  'DELETE /api/portal/hegroups/:id': { res: Ok }
  'POST /api/portal/hegroups/:id/members': { body: Input<typeof inputs.heGroupMemberInput>; res: HeGroupMember }
  'DELETE /api/portal/hegroup-members/:id': { res: Ok }

  'GET /api/portal/photos': { res: Photo[] }
  'POST /api/portal/photos/:id/approve': { res: Ok }
  'DELETE /api/portal/photos/:id': { res: Ok }

  'GET /api/portal/prayers': { res: PrayerRequest[] }
  'DELETE /api/portal/prayers/:id': { res: Ok }

  'GET /api/portal/sacrament': { res: SacramentProgram[] }
  'POST /api/portal/sacrament': { body: Input<typeof inputs.sacramentInput>; res: SacramentProgram }
  'PUT /api/portal/sacrament/:id': { body: Partial<Input<typeof inputs.sacramentInput>>; res: Ok }
  'DELETE /api/portal/sacrament/:id': { res: Ok }

  // Whether the ward can text, and what its texts call it. Asking for a name asks for both.
  'GET /api/portal/texting': { res: { texting: boolean; smsName: string | null; wanted: string | null } }
  'POST /api/portal/texting': { body: Input<typeof inputs.askTextingInput>; res: Ok }
  // Only the site's owner. The :id is a ward's.
  'GET /api/portal/text-wards': {
    res: {
      id: number
      slug: string
      name: string
      stake: string
      city: string
      texting: boolean
      smsName: string | null
      wanted: string | null
      /** How many phones signed up. */
      people: number
    }[]
  }
  'PUT /api/portal/text-wards/:id': { body: Input<typeof inputs.approveTextingInput>; res: Ok }

  // Also only the site's owner, and about every ward.
  'GET /api/portal/text-safety': {
    res: {
      /** What's paused for every ward. */
      everything: boolean
      groups: NumberGroup[]
      /** Wards that can text, and their last 24 hours. */
      wards: (TextStats & {
        id: number
        name: string
        /** What's unusual. */
        spikes: ('failed' | 'stopped')[]
        paused: boolean
        /** Everyone who can send its texts. */
        leaders: { id: number; name: string; sent: number; paused: boolean }[]
      })[]
      /** Open ones first, then those finished in the last 30 days. */
      reports: {
        id: number
        wardName: string
        reason: ReportReason
        note: string | null
        at: Date
        done: boolean
        text: { body: string; group: NumberGroup | null; at: Date | null } | null
        /** Whoever sent it, if a leader did. */
        leader: { id: number; wardId: number; name: string } | null
      }[]
    }
  }
  'PUT /api/portal/text-pauses': { body: Input<typeof inputs.pauseInput>; res: Ok }
  'PUT /api/portal/text-reports/:id': { body: Input<typeof inputs.reportDoneInput>; res: Ok }

  'PUT /api/portal/settings': { body: Partial<Input<typeof inputs.settingsInput>>; res: Ok }

  'GET /api/portal/signups': {
    res: {
      musical: MusicalSignup[]
      rsvps: (RsvpEvent & { responses: RsvpResponse[] })[]
      dateNights: (DateNightRow & { signups: { id: number; name: string; gender: string }[] })[]
      rides: (RideRow & { signups: { id: number; name: string }[] })[]
    }
  }
  'DELETE /api/portal/musical/:id': { res: Ok }
  'POST /api/portal/rsvp': { body: Input<typeof inputs.rsvpEventInput>; res: RsvpEvent }
  'PUT /api/portal/rsvp/:id': { body: Partial<Input<typeof inputs.rsvpEventInput>>; res: Ok }
  'DELETE /api/portal/rsvp/:id': { res: Ok }
}>

export type ApiKey = keyof Api

/** What a server value looks like after it has been through JSON. */
export type Json<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Json<U>[]
    : T extends object
      ? { [K in keyof T]: Json<T[K]> }
      : T
