# Move to Cloudflare, then two-way texting through Bird

Replaces every earlier texting brief. Written December 28, 2026. Registration and open questions are kept outside the repo.

## Goal

Every ward shares four phone numbers, one per group. Leaders send a template or their own message, and members can text back.

- The number texted says which group.
- The member's verified phone says which ward.

Start with one pilot ward on Bird, using all four numbers. Nobody uses texting today, so there are no texting habits or real consent to preserve. Don't assume the rest of the real database is empty.

## Rules for the whole project

- Work on `main`, with no pull requests. Pushing deploys and migrates the real database, so push only what's safe on the real site. Stop after each phase.
- Texting stays off for every ward until Phase 7.
- Follow `CLAUDE.md`, and update it in the same commit when a rule changes. Migrations must work with the old code too: add first, drop in a later deploy.
- Don't create accounts, buy numbers, submit a registration, spend money or text a real person.
- Real sending needs `LIVE_SMS_ENABLED`, off by default. `test` texts only `TEXTING_TEST_NUMBERS`, and `on` texts everyone. Everything is built and tested against a stand-in for Bird.
- `FREEFORM_SMS_ENABLED` is on by default. When it's off, leaders can send only unedited templates, and can't type replies. The server enforces it.
- Keys come from environment variables. Never commit or log them.
- Run `npm run check` before calling a phase done.

## Phase 1: Move from Vercel to Cloudflare

Nothing about texting changes here. The database stays on Neon.

**Start with a small test.** Run the API locally in the Workers runtime and prove these work before moving anything: Hono, the Neon driver, bcrypt sign-in, Google sign-in, sealing with AES-GCM, environment variables and a photo upload. Report the results. If something can't work, stop and say so.

**Then move:**

| Today | On Cloudflare |
| --- | --- |
| `api/index.ts`, the one Vercel function | One Worker that serves the API and the built site |
| Vercel Blob | R2, private. Photos are still read through `/api/uploads/` |
| `waitUntil` from `@vercel/functions` | The Worker's own `waitUntil` |
| `crons` in `vercel.json` | Cron Triggers, calling the jobs directly |
| Redirects, rewrites and headers in `vercel.json` | The same rules in the Worker, including the CSP, `ward.html` and `index.html`, and `no-referrer` on booking links |
| `build:deploy` | A deploy that runs `check`, then `db:migrate`, then publishes, only for `main` |

**Don't lose these protections.** The code uses `VERCEL` and `VERCEL_ENV` to know it's the real site. Without them, cookies could lose `secure`, texting could think it's in development, and every visitor would share one rate limit.
- Replace them with one setting for "this is the real site", and refuse to start if it's missing on a hosted deploy.
- Read the visitor's address only from Cloudflare's own header.
- Preview deploys must never use the real database.

**Switching over:**
1. Deploy to a temporary address against made-up data, and check every page and sign-in.
2. Copy photos to R2, compare the counts, and keep the originals.
3. Give Tyler a list of settings to enter. Reuse the existing secrets, or saved Google connections stop working.
4. Turn off Vercel's deploys and jobs before Cloudflare's start, so migrations and jobs never run from both.
5. Move the domain when Tyler says so. Keep Vercel ready to switch back to for a week.

Remove the Vercel packages and `vercel.json` in a later deploy.

**Done when** every page, sign-in, photo, calendar connection, redirect and daily job works on Cloudflare, with the same security headers.

## Phase 2: Numbers, verified phones, consent and opt-outs

Built. `CLAUDE.md` has the rules that came out of it.

**Numbers**

| Group | Label for members | Label in the portal |
| --- | --- | --- |
| `executive_secretary` | Executive Secretary | Bishopric |
| `elders_quorum` | Elders Quorum | Elders Quorum |
| `relief_society` | Relief Society | Relief Society |
| `ward` | Ward | Ward announcements |

- Members never see a number called "Bishop" or "Bishopric". Today's texts start with "Bishopric:", so change that.
- Store numbers in the database. Look up by ward and group, then fall back to the shared number, so a ward could have its own later.

**Wards**
- Anyone can start a ward at `/start`, so a ward can't text until Tyler approves it. Replace the rule that only one ward can have texting with this approval.
- Each approved ward has an SMS name of up to 20 characters, like "Orchard 7th". Tyler approves changes to it.

**Phones**
- A verified phone belongs to a person, not a ward, and can be linked to more than one ward. This is a deliberate exception to "every row belongs to one ward". Write the reason beside it and in `tests/wards.test.ts`.
- Verify with a code the person asks for. Limit codes by phone and by address. A code is sent only when asked for, and never to a number that sent STOP.
- An imported list or a leader typing a number never links a phone to a ward for routing.

**Consent**
- One unticked box covers all four numbers in one ward. It names the app, the ward, each group and what it sends, says message frequency varies, says message and data rates may apply, and explains STOP and HELP.
- The person also confirms they're 18 or older. No youth or Primary messaging.
- Only members can opt themselves in. Remove the leader's way of recording consent. Old consent doesn't count.
- Booking appointments uses this same consent. Someone who doesn't opt in can still book.
- Say on the page who can read replies: the bishopric and executive secretaries can read all four inboxes, and a presidency can read its own. Tyler, who runs the site, can too.
- Save the time, source, exact wording, phone, ward and choices.
- After opting in, offer one button that saves all four contacts.
- Moving wards: the person confirms the new ward with one tap. Opt-outs follow the phone.

**Preferences**
- Categories: Appointments, Ministering ("Recommended", can be turned off), Service, Activities, Teaching and speaking, Ward announcements, Schedule changes, Direct messages.
- The page has switches for each number and category, plus "Stop all texts". Opening it needs a verified phone.

**Opt-outs**
- Save them by our number's group and the person's phone, with no ward. They survive ward moves, imports and deleted members.
- Keep existing opt-outs. Apply them to all four numbers.
- STOP blocks everything from that number, including Recommended texts and replies. The other numbers still work.
- "Stop all texts" blocks all four in our database.
- Clear plain-language requests, like "please stop texting me", count as opt-outs. Confirm once, then stop.
- After STOP, only texting START to that number resumes it. The page says so.
- SETTINGS is our own keyword. It replies with a link and doesn't opt anyone out.

**Done when** a made-up person can verify a phone, opt in, change preferences and opt out, all with the mock.

## Phase 3: Bird and our own send queue

Built before Phase 2, so nothing depends on Twilio any more. Bird can't schedule texts, so we do.

**How a text goes out**
1. It's saved with the number it goes from, as `queued` if it goes now or `waiting` if it goes later.
2. One that goes now is handed to Bird right away. A job sends the waiting ones when they're due.
3. The job claims each text in one SQL statement, so two runs can't send the same one. Then it checks the ward, opt-outs and the appointment again.
4. Bird's webhook moves it to sent, delivered or failed. Updates come in any order, so a text never goes back a step.

**What Bird's answers mean**

| Answer | What we do |
| --- | --- |
| 202 | Save Bird's id |
| 429, or 503 with `E01033` | It wasn't sent. Wait as long as `Retry-After` says and try again, at most 5 times |
| `E12077` or `E25000` | They opted out. Save that, and never try again |
| Any other 4xx | It wasn't sent. Show why |
| 5xx, no answer, or `E01004` | Ask once more with the same `Idempotency-Key`, which can't send it twice. If that's unclear too, mark it unknown and never send it again |

**The four numbers** are in `text_numbers`, by group, with an optional ward that has its own. Texts from the bishopric go from Executive Secretary. A bishopric list without a booking link goes from Ward. A reply goes from the number they texted.

**The job runs every 10 minutes**, not every minute. Each run wakes the database, and Neon charges for the time it's awake. Only reminders, retries and grouped alerts wait for it. While texting is off, it doesn't touch the database.

- Moving or cancelling an appointment cancels its waiting reminders in our database, right away.
- A late reminder that no longer makes sense is dropped.
- Lists still go only between 9 AM and 8 PM Mountain Time.
- Pictures stay with Bird for 30 days. We save their ids and types, and fetch one when a leader looks.
- Old columns and tables from Twilio stay until a later deploy.

**Done when** reminders and lists work against the stand-in, and running the job twice at once sends nothing twice.

## Phase 4: Replies and inboxes

Built. `CLAUDE.md` has the rules that came out of it.

**Who can read what**

| Who | Inboxes |
| --- | --- |
| Bishopric and executive secretaries | All four, with a filter that opens on Bishopric |
| Elders Quorum presidency | Elders Quorum |
| Relief Society presidency | Relief Society |

- The Ward inbox belongs to the bishopric and executive secretaries.
- Keep one conversation per ward, group and phone. The number now says which group a reply is for, so remove the 3-day guess (`UNCLEAR_DAYS`).
- Presidencies still never see that someone has met with the bishop.
- Releasing a leader removes access right away.
- Show who sent each reply. Leaders can assign a conversation and mark it done. Log views and sends.
- Leaders' reply alerts keep working and never quote the reply.

**Routing**
- One verified ward: it goes to that ward's inbox.
- A phone shared by people in the same ward: one conversation, shown as "Sam or Alex".
- Verified in more than one ward: ask which, with a numbered reply. Remember the answer for that conversation for 24 hours. Never guess.
- Unknown sender: reply once with a sign-up link. Reveal nothing about any ward or member.
- After a ward move, new messages go to the new ward. Old conversations stay with the old one.

**Pictures:** Bird keeps them for 30 days. Leaders can open them until then, and we still save only how many came.

**Done when** two wards can use the same number at once and no reply crosses between them.

## Phase 5: Templates and writing messages

Built. The words are in `shared/templates.ts`, and `CLAUDE.md` has the rules that came out of it.

**Format**

| When | Text |
| --- | --- |
| Opt-in confirmation, once, from the Ward number | App name, ward, the four groups, frequency, rates, HELP and STOP |
| First text from each number | `Orchard 7th EQ: {message} Save this number as Orchard 7th Elders Quorum. Reply STOP to opt out.` |
| New message | `Orchard 7th EQ: {message}` |
| About once a month from each number | The same, plus `Reply STOP to opt out.` |
| Active conversation (last 24 hours) | Only the message, unless they belong to more than one ward |

- Short labels: "Exec Sec", "EQ" and "RS". The Ward number's texts start "Orchard 7th Ward:". Don't repeat "Ward" if the SMS name already ends with it.
- A new free-form message ends with the leader's name, like "- Jane S."

**Templates.** `{link}` is at most 33 characters: `https://ldsward.app/s/` and 11 random ones.

Executive Secretary
- appointment_invite: Please schedule a time with the bishopric: {link}
- tithing_declaration: Tithing declaration is open. Pick a time: {link}
- appointment_booked: You're booked for {date} at {time}. Details: {link}
- appointment_reminder: Reminder: your appointment is {date} at {time}. Details: {link}
- appointment_changed: Your appointment was changed. New time: {link}
- appointment_canceled: Your {date} appointment is canceled. Rebook: {link}

Elders Quorum and Relief Society
- ministering_interview: Pick a time for a ministering interview: {link}
- presidency_invite, for their other appointments: Please schedule a time with the presidency: {link}
- ministering_reminder: A friendly reminder to reach out to those you minister to.
- org_activity: You're invited to an activity {date} at {time}. Details: {link}
- The appointment booked, reminder, changed and canceled templates, for their own appointments

Ward
- ward_activity: Ward activity {date} at {time}. Details: {link}
- ward_activity_reminder: Reminder: ward activity {date} at {time}. Details: {link}
- schedule_change: Church meeting times changed for {date}. Details: {link}
- event_canceled: The event on {date} is canceled. Details: {link}
- announcement: New ward announcement: {link}

**Length**
- GSM-7 is 160 characters, or 153 each when split. Unicode is 70, or 67 each. Characters like `€ [ ] { } \ ~ ^ |` count twice.
- Convert curly quotes and long dashes to plain ones.
- An unedited template fits in 1 segment, even with a 20-character ward name and the monthly STOP line. A first text can take 2.
- Free-form messages stop at 3 segments (`MAX_SEGMENTS`), not counting what a first text adds.
- `FREEFORM_SMS_ENABLED=off` leaves only unedited templates.

**Writing**
- Leaders start from a template or from scratch, and choose a category for a free-form message.
- Show a live preview, segments, how many people, who is skipped and why, and the estimated cost.
- Save the template and its version, whether it was edited, and the final text.
- Remind leaders not to include private details, such as worthiness, finances, health or temple recommends.
- Allow only links to our own domain. Warn about commercial, fundraising or political wording. Don't hold messages for Tyler to read.
- Confirm before a ward-wide send.

**Links**
- Short, random, expiring and revocable, with limits on wrong guesses.
- Opening one confirms nothing by itself. A page shows no more than booking links do today unless the phone is verified.
- Appointment and ministering interview templates use the existing booking pages. Activity templates link to the calendar event.

**Done when** each template and a free-form message go from writing to the mock provider, with the right format each time.

## Phase 6: Safety controls

Built. `CLAUDE.md` has the rules that came out of it.

- Limits for each ward and each leader: 1,500 and 600 texts in 24 hours (`DAY_LIMITS`). Automatic texts don't count.
- Tyler can pause one leader, one ward, one number or everything. Waiting texts are held, and go once it ends if they aren't too late.
- Track opt-outs and failures by ward, and alert Tyler to spikes: at least 10 failures that are 20% of a day's texts, or 5 people who stopped that are 3% of those texted.
- Members can report a message. Only Tyler sees it.

**Done when** each pause stops waiting texts as well as new ones.

## Phase 7: Turn Bird on

Checked in Bird's docs and dashboard on December 28, 2026: [sending](https://bird.com/docs/guides/sms/sending-sms), [opt-outs and keywords](https://bird.com/docs/guides/sms/opt-outs-and-keywords), [events](https://bird.com/docs/guides/sms/events), [webhooks](https://bird.com/docs/guides/webhooks), [idempotency](https://bird.com/docs/guides/idempotency), [10DLC](https://bird.com/docs/guides/sms/10dlc), [test numbers](https://bird.com/docs/guides/sms/migrate).

**Good to know**
- All four numbers share one registration. Don't build per-ward registration. Keep the company, app and support names in settings.
- Bird checks the owner's ID and the business before it takes a registration.
- Countries are blocked until turned on. Turn on only the United States.
- US stop words: stop, stopall, unsubscribe, cancel, end, quit, revoke, optout, opt out. Start words: start, unstop. Bird answers these and HELP itself, so we never send a second answer. Its HELP answer doesn't name us, so write our own for each number.
- There's no free sandbox. Bird has test numbers that act out each result, but they need a real number to send from, and they're billed.
- Bird rejects `scheduled_at` and `track_clicks`.
- "Stop all texts" and plain-language opt-outs stay in our database only. A manual block in Bird might survive START.

**In order**
1. Tyler: verify ID and business, then register the brand and campaign.
2. Tyler: turn on the United States, add money and buy four numbers. Save them with `npm run text:numbers`.
3. Add a webhook to `/api/bird/webhook` for `sms.received`, `sms.accepted`, `sms.sent`, `sms.delivered`, `sms.undelivered`, `sms.failed`, `sms.rejected`, `sms.expired` and `sms_suppression.created`.
4. Set `BIRD_API_KEY`, `BIRD_WEBHOOK_SECRET` and `TEXTING_TEST_NUMBERS`, then `LIVE_SMS_ENABLED` to `test`.
5. Text Bird's test numbers, then Tyler's own phone. Check that START arrives as `sms.received`, because the docs don't say so.
6. A few leaders, then one ward, with `LIVE_SMS_ENABLED` set to `on`.

**Done when** the pilot ward has sent, received, stopped and started again on all four numbers.

## Tests must cover

- Two wards using one number at once: replies never cross.
- Shared phones, a phone in two wards, unknown senders, and a ward move mid-conversation.
- An unapproved ward can't text, and importing someone's number never affects where their replies go.
- STOP blocks one number, including Recommended texts and replies, while the others work. START resumes only that number.
- SETTINGS opts nobody out.
- `FREEFORM_SMS_ENABLED` off: no API path sends custom text.
- `LIVE_SMS_ENABLED` off: nothing reaches Bird. On `test`, only the test numbers do.
- Segment counts, and every unedited template in 1 segment with the longest ward name and dates.
- Repeated webhooks, overlapping queue runs and unclear failures never send a text twice.
- Moved and cancelled appointments don't send old reminders.
- Presidencies can't open another inbox, and released leaders lose access.

## Left for later

- Speaking invitations and program reminders, ministering assignments, service sign-ups, teaching reminders and building cleaning. They need pages that don't exist yet.
- `new_message` links and a private inbox for members.

## Finish with

What works, what's untested, and a setup checklist for Tyler, saved in `private-notes/`.
