# Texting, leader schedules and calendar sync

**Status:** All six phases are built, 2026-12-24. Real Google and Twilio accounts haven't been tried yet. Texting moved from Twilio to Bird on 2026-12-28, so `specs/cloudflare-and-texting.md` replaces everything here about Twilio, one shared number and who a reply belongs to.

A secretary picks a list of members, texts each one a link, and members book their own time with the bishop or a counselor. Replies come back to one shared inbox. Bookings show up on each leader's own Google or Apple calendar, and the leader's other commitments keep those times from being offered.

The pattern comes from Lever (`~/Developer/lever`: `specs/inbox.md`, `specs/online-booking.md`, `specs/calendar-sync.md`). We copy the ideas and some small pure functions, and leave out what a single ward doesn't need: multiple companies, carrier registration screens, AI replies and native apps.

## How it works, start to finish

1. The secretary sets each leader's hours: "Bishop, Sundays 1:00 to 4:00 PM."
2. In **Messages**, they choose **Text a list**, filter to "Elders Quorum, no tithing declaration booked," and write a message with a booking link in it.
3. Each member gets their own text from the ward number. It is never a group thread.
4. The member taps the link, sees open times and books. No account.
5. The booking appears in the portal and on the leader's calendar. The member gets a confirmation, then reminders a day and an hour before.
6. If the member texts back instead, the reply lands in the inbox and any secretary can answer.
7. The list shows who booked, who replied, who hasn't answered and whose text failed. **Text again** reaches only those who haven't booked.

## Decisions

| Question | Decision |
| --- | --- |
| Texting provider | Twilio, from one ward number. We assume the account, keys and number exist (see Twilio setup). |
| One text or a group thread? | One text per member. Replies are private to the inbox. |
| How are open times made? | Worked out from leaders' hours. Nobody adds times one by one any more. |
| Who takes a booking when several leaders could? | The member picks a leader or "First available." First available goes to whoever is free with the fewest bookings that week. |
| Which way does calendar sync go? | Bookings go out. Only busy times come in. Editing an event in Google or Apple never moves an appointment. |
| Who can read private notes to the bishop? | The bishopric role only. A new Secretary role can schedule and text without seeing them. |
| Who can be texted from a list? | Members with a mobile number and recorded consent who haven't opted out. |
| First leaders | The bishop and both counselors. The design allows any leader, so quorum and Relief Society presidencies can be added later (phase 6). |

## Where we start from

- `appointment_slots` holds open times that someone adds by hand. `leader_name` is text, not a link to `leaders`.
- `portal_users` and `leaders` aren't connected, so an account doesn't know which leader it belongs to.
- `members` has name, phone, email, birthday, calling and photo. It has no gender, organization or consent.
- Roles are `bishopric`, `clerk` and `activities`. Executive secretaries share the bishopric role today.
- Neon's HTTP driver has no transactions, so writes that must succeed together go in one SQL statement.

## Roles

Add a `secretary` role and four permissions to `shared/permissions.ts`.

| Permission | Allows | Bishopric | Secretary | Clerk | Activities |
| --- | --- | --- | --- | --- | --- |
| `appointments` | See, book, move and cancel appointments | Yes | Yes | | |
| `appointment_notes` (new) | Read what members wrote to the leader | Yes | | | |
| `schedules` (new) | Set leaders' hours, days off and appointment types | Yes | Yes | | |
| `messages` (new) | Read the inbox and reply | Yes | Yes | | |
| `outreach` (new) | Text a list | Yes | Yes | | |
| `members` | Member list, now with organization and consent | Yes | Yes | Yes | |

- Phase 6 added the `elders_quorum` and `relief_society` roles, with `appointments`, `schedules` and `messages` for their own leaders, members and texts only. `leaders.organization` says who is in a presidency, and only the bishopric can set it. Two permissions were split off so presidencies don't get them: `appointment_types` and `match_numbers`.
- `outreach.organization` and `text_messages.organization` save whose each text is. A reply takes it from the last text sent to that person, because the ward has one number.
- An appointment type can't mix a presidency with other leaders. Otherwise "First available" could book an elder with the Relief Society president.
- The secretary role also gets `announcements`, `events` and `sacrament`. It does not get `accounts`, `settings` or `prayers`.
- The server leaves notes out of the response for anyone without `appointment_notes` and says only that a note exists. Hiding them on screen isn't enough.
- `accounts` gains an optional **This person is** field that links a login to a `leaders` row. A linked leader can connect their own calendar. Nobody can connect a calendar for someone else.
- No existing account changes role. After launch the bishop moves executive secretaries to Secretary in Portal accounts.
- `CLAUDE.md` says only the bishopric role sees appointments. Phase 1 changes that rule to "only the bishopric role sees appointment notes."

## Schedules and booking

### Setting hours

**Portal → Schedules** has one card per leader who takes appointments:

- **Weekly hours:** any number of spans per weekday, in Mountain Time.
- **Changes for a date:** "closed" (Easter Sunday) or "extra hours" (Tuesday 7:00 to 9:00 PM).
- **Break between appointments:** 0, 5, 10 or 15 minutes.

**Appointment types** move here too. Each has a name, description, length, the leaders who can hold it, and whether it is listed publicly. An unlisted type still works from a link.

Starting values, for the bishop to confirm before launch:

| Type | Length | Held by |
| --- | --- | --- |
| Meet with the Bishop | 30 min | Bishop |
| Temple Recommend Renewal | 15 min | Bishop and counselors |
| Initial Living Ordinance Interview | 30 min | Bishop |
| Ecclesiastical Endorsement | 15 min | Bishop and counselors |
| Tithing Declaration | 15 min | Bishop |
| Ministering Interview (new, unlisted) | 15 min | Nobody until chosen |
| Meet with Other Ward Leader | 30 min | Counselors |

### Working out open times

`openTimes()` in `shared/schedule.ts` is a pure function with its own tests. For a type and a date range:

1. Take each leader who can hold the type, and their weekly hours with that date's changes applied.
2. Step through each span by the type's length plus the leader's break.
3. Drop times that overlap an appointment or a busy time, counting the break on both sides.
4. Drop times less than 12 hours away or more than 28 days away.

Reminders depend on the 28-day limit: Twilio schedules texts at most 35 days ahead.

### The booking page

`/appt?type=tithing` keeps working. The page becomes: what it's for, who with (or First available), a day, a time, then details.

A link in a text is `/b/<token>`. It opens the same page with the type chosen and says "Booking for Sarah," with a **Not you?** link that switches to the ordinary form. It shows a first name and nothing else about the member. The token is random, works for 60 days, and stops working when the member is deleted.

After booking, the page shows the time and a link to move or cancel. The same link goes in the confirmation text.

### No double booking

A database rule enforces this, because two people can press Book in the same second:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (leader_id WITH =, tstzrange(starts_at, ends_at) WITH &&)
  WHERE (status = 'booked' AND leader_id IS NOT NULL);
```

The server checks that the time is still offered, then inserts. If the rule rejects it, the member sees "Someone just took that time" and fresh times. First available tries the next free leader before giving up. Moving an appointment is one `UPDATE`, so the old time is never lost if the new one is taken.

Tests load `btree_gist` into PGlite in `tests/setup.ts` and `tests/migrations.test.ts`.

### In the portal

**Appointments** becomes a week view with the bishop and counselors side by side, plus the current list for phones. Busy times show as a plain "Busy" block. From here a secretary can book for a member who calls in, move or cancel, and choose whether to text the member about it.

Booking by hand over a busy time is allowed, with a warning. Over another appointment it is not.

## Members and consent

New fields on `members`: gender, organization (Elders Quorum or Relief Society), a normalized mobile number, and text consent with its date and source.

- Organization is suggested from gender and can be changed.
- The survey asks for gender and adds an unchecked box: "Text me about appointments, interviews and ward activities from the Provo YSA 172nd Ward. Message and data rates may apply. Reply STOP to opt out, HELP for help."
- The booking form has a similar box for confirmations and reminders for that appointment only.
- A leader can record consent given in person. We save who recorded it and when.
- Phone numbers are stored as `+18015551234`. Numbers that can't be read are listed for a leader to fix.
- Existing members start with no consent. Nobody is assumed to have agreed.

Roster import is not part of this spec.

## Messages

### The inbox

**Portal → Messages** follows Lever's layout: conversations on the left, the open one on the right. On a phone it's one or the other.

- Filters: **All**, **Unread**, **Unknown numbers**.
- Each row has a name, the last message, the time and an unread dot. Unread is per person, so one secretary reading a text doesn't hide it from another.
- A thread shows texts with who sent them, and small lines for events such as "Booked with Bishop, Sun Jan 10 at 1:30 PM." It never shows the appointment type or notes.
- Failures appear under the message in plain words: "Not sent: this isn't a mobile number."
- When someone can't be texted, the box is replaced with the reason.
- A number we don't know gets its own thread, with **Link to a member**.
- The open page checks for new messages every 15 seconds, and stops while the tab is hidden.

Texts aren't private enough for confessions or personal details. The first text to each person ends with "Please don't text private details," and the inbox repeats this above the reply box.

### Texting a list

**Text a list** is one page with three parts:

1. **Who:** first, the one choice of what to invite them to book, or just a message. It fills in the message, sets what the link is for, and leaves out anyone who booked one of those since a date. Clearing the date texts them too. Then who: Everyone, Elders Quorum, Relief Society, men, women, a home evening group, or picked names. It shows the count and names, and lists who is left out and why: no number, no consent or opted out.
2. **What:** a template for each appointment type (`templateFor()` in `shared/outreach.ts`) fills in the message, without saying what the appointment is about. The leader can change the message, with `{first name}` and `{booking link}`. A preview shows a real recipient's version, its length, and how many texts it counts as. Emoji and curly quotes cut a text from 160 characters to 70, so the page points them out and offers to replace the quotes.
3. **Send:** a test to yourself, then a confirmation naming the count: "Text 64 people now?"

Rules:

- Lists send between 9:00 AM and 8:00 PM Mountain Time. Replies to one person can go any time.
- The first text to anyone names the ward and includes "Reply STOP to opt out."
- The list of people is fixed when it's sent. Consent and opt-outs are checked again for each person as their text goes.
- Afterward the page shows Sent, Delivered, Failed, Replied and Booked, with names.

### Sending without a queue

Vercel functions can't run forever, so a list goes out in batches of 20:

1. `POST /api/portal/outreach` saves the message and its recipients as `queued`.
2. The page calls `POST /api/portal/outreach/:id/continue` until none are left, showing "40 of 64 sent." If the tab closes, sending stops and the page offers **Continue**.
3. Each batch claims its rows with one `UPDATE … WHERE status = 'queued' … RETURNING` before calling Twilio, so two open tabs can't text someone twice.
4. If the server stops between claiming a row and hearing from Twilio, that row becomes `unknown`. It is never retried automatically, because the text may have gone out. A person decides.

### Automatic texts

| When | Text |
| --- | --- |
| Booked | "You're set with Bishop Lee, Sun Jan 10 at 1:30 PM, [place]. Change it: [link]" |
| Moved or cancelled | The new time, or that it's cancelled with a link to book again |
| 24 hours before | A reminder with the change link |
| 1 hour before | A short reminder |

- They say "your appointment," never what it is for.
- They go only to people who agreed. Otherwise the page tells the member to write the time down, as it does today.
- Reminders are handed to Twilio when the appointment is booked (`ScheduleType=fixed`), so no frequent job is needed. A reminder less than 15 minutes away is skipped.
- Moving or cancelling an appointment cancels its scheduled texts. If Twilio doesn't confirm, the appointment shows "A reminder may still go out," and the daily job tries again.

## Twilio setup

Assumed done outside the code:

- A Twilio account with a US number.
- An approved carrier (A2P 10DLC) registration. Without one, US carriers block every text with error 30034.
- The number inside the Messaging Service tied to that registration. Scheduled texts also require a Messaging Service.
- The service's incoming webhook set to `<APP_URL>/api/twilio/inbound`, and status callbacks to `<APP_URL>/api/twilio/status`.
- Advanced Opt-Out turned on, so Twilio answers STOP and HELP and tells us which was sent.

**Incoming texts.** The route verifies `X-Twilio-Signature` with Twilio's own library against `APP_URL`, never the request's Host header. It saves the message once by its Twilio id, so a repeated webhook changes nothing. It replies with empty TwiML. Only the number of pictures and videos is saved. Twilio keeps the files, and the inbox gets them from there when a leader opens the conversation, through a route that checks who is asking.

**Opt-outs.** STOP records the number in `text_opt_outs` and cancels its scheduled texts, because Twilio doesn't cancel those itself. START clears it. Error 21610 when sending is treated as an opt-out too. Opt-outs belong to the number, so they survive deleting and re-adding a member.

**Delivery updates** can arrive out of order. A status only moves forward: queued, sent, then delivered or failed.

**Safety outside production.** With no Twilio keys, texts are saved as "simulated" and nothing is sent. Outside `VERCEL_ENV=production`, real texts go only to numbers in `TEXTING_TEST_NUMBERS`. A preview deployment can never text the ward.

**Testing on the real site.** While `TEXTING_TEST_NUMBERS` is set in production, texts to other numbers are refused rather than simulated, because a pretend text would count as someone's introduction and use up their reminders. The public isn't offered texts, and leaders see why someone can't be texted.

## Calendar sync

Each leader opens **Your calendar** in the portal. `portal_users.leader_id` says which leader an account is, and the bishopric sets it under Portal accounts.

### Google Calendar

- **Out:** we create a separate "Ward appointments" calendar in their account and keep bookings on it. We only touch calendars we made.
- **In:** we read busy times from their main calendar. The permission we ask for can't see titles, guests or places.
- **Scopes:** `calendar.app.created`, `calendar.freebusy` and `email`.
- Busy times are read when someone opens the booking page, if the last read is over 5 minutes old, and again just before a booking is saved. If Google doesn't answer in 3 seconds, we use the last read.
- Bookings are written right after they're saved. If that fails, the booking still stands. We try again at the leader's next change and in the daily job.
- If access is revoked, the leader and secretaries see "Google Calendar disconnected" in the portal, and **Connect again**.

The Google app must be set to "In production." In "Testing," Google expires connections after 7 days. Until Google verifies the app, leaders may see a warning screen, and Google caps such apps at 100 users.

### Apple Calendar

- **Out:** a private link the leader subscribes to. It works for Outlook too. Apple refreshes it on the device's own schedule, from minutes to a day, so it isn't instant.
- **In:** not in the first version. Apple's only simple way is publishing the leader's calendar at a link anyone can open. Leaders who only use Apple can add "closed" times under Schedules, or keep a Google calendar for busy times.

The link's token is stored only as a hash and shown once. **Get a new link** turns off the old one. The feed returns 404 when the leader's account is removed.

### What calendars show

The title is "Ward appointment," with the time and a link to the portal. Never the member's name, the appointment type or notes, because calendars show up on shared screens and lock screens.

## Data

One migration per phase. Every foreign key to `members` deletes with the member, except that appointments keep the name typed at booking.

| Table | Change |
| --- | --- |
| `leaders` | Add `takes_appointments`, `break_minutes` |
| `portal_users` | Add `leader_id` (unique, optional) |
| `leader_hours` (new) | `leader_id`, `weekday`, `starts`, `ends` |
| `leader_date_changes` (new) | `leader_id`, `date`, `kind` (`closed`, `extra`), `starts`, `ends`. A closed row with no times is the whole day. |
| `appointment_types` | Add `minutes`, `listed` |
| `appointment_type_leaders` (new) | `type_id`, `leader_id` |
| `appointments` | Add `leader_id`, `leader_name`, `type_id`, `starts_at`, `ends_at`, `status` (`booked`, `cancelled`), `member_id`, `manage_token`, `texts_ok` |
| `members` | Add `gender`, `organization`, `mobile`, `text_consent_at`, `text_consent_source`, `text_consent_by` |
| `text_opt_outs` (new) | `mobile` (key), `at` |
| `text_threads` (new) | `mobile` (unique), `member_id` (optional) |
| `text_messages` (new) | `thread_id`, `direction`, `body`, `pictures`, `kind` (`person`, `list`, `automatic`), `reminder`, `author_id`, `appointment_id`, `twilio_sid` (unique), `status`, `error_code`, `send_at`, `created_at` |
| `text_reads` (new) | `user_id`, `thread_id`, `last_message_id` |
| `outreach` (new) | `request_key` (unique, so pressing Send twice makes one list), `body`, `type_id`, `audience` (in words), `created_by`, `created_at` |
| `outreach_recipients` (new) | `outreach_id`, `member_id`, `token` (unique), `status`, `skip_reason`, `claimed_at`. Unique per list and member. The text points back here with a unique `text_messages.recipient_id`, so the database refuses a second text. |
| `portal_users` | Add `leader_id` |
| `google_calendars` (new) | One per account: `email`, `sealed_tokens`, `calendar_id`, `written` (what that calendar holds), `writing_until`, `busy` (times only), `busy_read_at`, `revoked_at`. Busy times and what's written are on this row, so one statement always changes them together. |
| `calendar_feeds` (new) | One per account: `token_hash`, `last_read_at` |

### Moving existing bookings

- Booked slots become appointments with their own times. `leader_id` is filled where `leader_name` matches one leader, and the typed name is always kept.
- If two old bookings for one leader overlap, both are kept. The later one gets no `leader_id`, so the no-overlap rule can still be added, and it is flagged in the portal.
- Open slots that nobody booked become "extra hours" where the leader matches. The rest are listed for a secretary to re-enter.
- `appointment_slots` stays for one release, then a later migration drops it.
- `tests/migrations.test.ts` covers each case.

### Keeping less

The daily job deletes texts after 12 months, appointment notes 90 days after the appointment, and expired tokens.

## API

New endpoints go through `shared/contract.ts` and `leaderRoute` or `publicRoute`. Four don't speak JSON, so `server/route.ts` gains a `rawRoute` that still records who may call it, and `tests/access.test.ts` lists them:

| Route | Protected by |
| --- | --- |
| `POST /api/twilio/inbound`, `POST /api/twilio/status` | Twilio's signature |
| `GET /api/calendar/feed/:token` | The token, rate limited |
| `GET /api/calendar/google/callback` | The signed-in leader and a signed state value |
| `GET /api/cron/daily` | `CRON_SECRET` |

New public JSON endpoints, which `CLAUDE.md` says to stop and confirm:

- `GET /api/invite/:token`: first name, type and whether they've booked
- `POST /api/invite/:token`: book as that member. The answer has the time and leader, not their details.
- `GET`, `PUT` and `DELETE /api/appointments/manage/:token`: see, move or cancel your own appointment

`GET /api/appointments/slots` and `POST /api/appointments/book` change shape, from a slot id to a type, leader and start time.

## Settings to add

| Variable | For |
| --- | --- |
| `APP_URL` | Links in texts, and checking Twilio's signature |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` | Texting |
| `TEXTING_TEST_NUMBERS` | Who can get real texts. In production, leaving it out means everyone |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Calendar |
| `CONNECTION_ENCRYPTION_KEY` | Encrypting Google credentials in the database |
| `CRON_SECRET` | The daily job |

Secrets go in `.env` and Vercel, never in the repo. One daily job is all this needs, which Vercel's Hobby plan allows.

## Privacy

- Message bodies, phone numbers and tokens are never logged. Logs have ids, counts and Twilio error codes.
- `tests/privacy.test.ts` gains checks that public responses never include busy times, booked times, other members' names, notes or phone numbers.
- `/b/<token>` pages set `Referrer-Policy: no-referrer` and are rate limited.
- The privacy page must say we text people, that Twilio carries the texts, how long we keep them, and how to stop. Carriers also check for this.

## Build order

Each phase is useful alone.

| Phase | What | Done when |
| --- | --- | --- |
| 1. Schedules and booking | Secretary role, leader hours, open times, week view, move and cancel, migration | Two people booking the same time at once gives one booking. A secretary can't get notes from the API. Old bookings survive the migration. |
| 2. Members and consent | Gender, organization, mobile, consent, survey changes | A list can be filtered by organization, and shows who can't be texted and why |
| 3. Inbox and automatic texts | Twilio, webhooks, threads, opt-outs, confirmations, reminders | A real phone can text in, get a reply, book, get a reminder and STOP. Forged webhooks are refused. |
| 4. Texting a list | Filters, preview, batches, results, personal links | A list to test numbers sends once each, even with two tabs open or a closed tab |
| 5. Calendar sync | Google both ways, Apple link | A Google event hides that time within 5 minutes. A moved booking moves on Google. |
| 6. Presidencies | Elders Quorum and Relief Society presidencies with their own schedules | They see only their own appointments and replies to their own lists |

Phases 1 and 2 need no outside accounts. Phase 5 can come before 3 if Twilio's approval is slow.

## Not in this version

- Group threads, picture messages, calls or voicemail
- Sending a list at a later time, or repeating lists
- Alerts to a secretary's phone when a reply arrives. They have to open the inbox.
- Busy times from Apple or Outlook
- Roster import from LCR
- More than one ward

## Open questions

Each has a default, so none blocks phase 1.

| Question | Who | Default |
| --- | --- | --- |
| Who can hold each appointment type? | Bishop | The table above |
| Should executive secretaries stop seeing notes to the bishop? | Bishop | Yes |
| Do ministering interviews belong to the quorum and Relief Society presidencies? They usually hold them. | Bishop | Bishopric first, presidencies in phase 6 |
| Is 12 months right for keeping texts? | Bishop | Yes |

## Sources

- Twilio: [scheduling](https://www.twilio.com/docs/messaging/features/message-scheduling), [opt-outs](https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out), [webhook security](https://www.twilio.com/docs/usage/webhooks/webhooks-security), [error 30034](https://www.twilio.com/docs/api/errors/30034), [delivery updates](https://www.twilio.com/docs/messaging/guides/outbound-message-status-in-status-callbacks), [text length](https://www.twilio.com/docs/glossary/what-sms-character-limit)
- Google: [connection expiry](https://developers.google.com/identity/protocols/oauth2), [unverified apps](https://support.google.com/cloud/answer/7454865), [calendar scopes](https://developers.google.com/workspace/calendar/api/auth)
- Vercel: [scheduled job limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
