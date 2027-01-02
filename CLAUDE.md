# Ward sites

This repo is public (`tyler16smith/lds-ward`, MIT), so never commit real people's details, secrets, or photos we don't have the rights to. Pushing to `main` deploys to the real site and runs new migrations on the real database. Open questions about Church policy, permission or registrations go in `private-notes/`, which git ignores, never in `specs/`.

Public ward sites and leader portals, one per ward, at addresses like `/provo-ysa-172`. Real members' details live here, so privacy comes before convenience.

## Commands

- `npm run dev`: site on 5173, API on 3001
- `npm run check`: types, lint, tests, migration check and build. Run it before you call work done. CI runs the same thing.
- `npm run worker`: the built site in Cloudflare's runtime, on your computer
- `npx vitest run tests/privacy.test.ts`: one test file. Tests use an in-memory Postgres and never touch the database in `.env`.
- `npm run db:generate -- --name what_changed`, then `npm run db:migrate`: change the database

Work on `main`. Don't create pull requests, and don't leave work on a branch. Pushing deploys the real site, so run `npm run check` first.

## Where things are

- `shared/contract.ts`: every API endpoint's types. Both sides are built against it.
- `shared/inputs.ts`: what the API accepts (zod). `shared/permissions.ts`: roles. `shared/time.ts`: Mountain Time. `shared/schedule.ts`: works out open appointment times.
- `server/schema.ts`: tables. `server/routes/`: endpoints. `worker/index.ts`: the Cloudflare Worker, with its jobs. `api/index.ts`: the old Vercel function.
- `src/components/ui/`: buttons, fields, forms, cards, dialogs. `src/index.css`: every color and font.
- `src/pages/`: one file per page. `src/pages/portal/`: one file per portal section.

## Hosting

- The real site is on Cloudflare. GitHub deploys it after each push to `main`, with the `deploy` job in `.github/workflows/check.yml`. It moved from Vercel on December 29, 2026.
- The old copy on Vercel stays for about a week in case we have to switch back. It gets no new deploys and runs no jobs. Until its code is removed, keep `vercel.json`, `api/index.ts` and the Vercel parts of `server/host.ts` working.
- Anything that depends on the host goes through `server/host.ts`: photos, work after the answer, the visitor's address, and `stage()`, which says whether this is the real site. Never read `VERCEL` or `VERCEL_ENV` anywhere else.
- A Worker refuses to run without `SITE_STAGE`, because guessing wrong would turn off secure cookies and rate limits.
- Redirects, headers and link previews are in `shared/hosting.ts`. Change `vercel.json` to match. `tests/hosting.test.ts` checks.
- Workers can't make random values or connect to anything while a file loads. Do it inside a function.
- `public/.assetsignore` keeps photos we don't have the rights to off Cloudflare.

## Wards

- Every row belongs to one ward, and nothing crosses between them. Every query names the ward, with `inWard(table, ward, ...)` from `server/ward.ts`. Get the ward from the route, never from what someone sent.
- `publicRoute` and `leaderRoute` pass `ward`. A leader's account works only in its own ward, except the site owner's (below). `siteRoute` is for the few things outside a ward, like the list of wards.
- Pages and `api()` never mention the ward: the router and `src/lib/ward.ts` add it. Links the server makes need `wardUrl()`.
- Whoever signs in with Google as an email in `SITE_OWNER_EMAIL` (commas separate them) can work in every ward. `currentUser(c, ward)` gives them an account in the ward asked for, with the role `site_owner`, so what they write still belongs to one ward. Only Google can start that session, never a password, and it can't read appointment notes. The role isn't in `ROLES`, so no ward can give it out.
- A new table needs `wardId()` in `server/schema.ts`. A reference to another table includes `ward_id`, so the database refuses to link two wards.
- `tests/wards.test.ts` tries every route from another ward and fails if a query leaves the ward out. Add new routes there. An exception needs a reason beside it.
- Never write a ward's name, city or temple into a page. They come from the ward's settings.
- A ward texts only once Tyler approves it (`wards.texting`) with a name for its texts (`sms_name`, 20 characters). Its leaders ask in Settings, and he answers at `/portal/text-wards`, which needs the `text_wards` permission that only `site_owner` has. Check the ward before showing anything about texts.
- A phone that someone entered a code for belongs to a person, not a ward, because one person can be in several. So `phone_codes`, `phone_sessions`, `text_questions` and `text_held` have no ward. `text_signups` ties a phone to each ward it agreed in.
- New pages go in `NEW_PAGES` in `tests/nav.test.ts`. Only pages from before there were several wards redirect from a short address.
- `/` is the landing page (`LandingPage.tsx`), which leads to `/start` and lists the `listed` wards. It leads with texting, then booking links and calendar sync, not a website. The message that retypes itself, the globe that turns with the mouse, and the lines that follow the scroll are in `src/components/landing/`. They all hold still for people who ask for less motion. It's the only page with a dark mode, which follows the device: tokens change in `src/index.css`, and white things need `dark:bg-surface`. Claim only what works on the real site today, and keep the note that texting is off for a new ward.
- `/demo` shows the real outreach page beside a member's phone, in a made-up ward. `src/lib/demoWard.ts` answers `api()` in the browser, so nothing reaches the server and nobody is texted. When an endpoint those pages use changes, change its answer there too. Rules and wording come from `shared/` (texts about appointments are in `shared/appointmentTexts.ts`), so never copy them into the demo. It's its own page load: link to it with `href`, not `to`.
- Link previews: `index.html` is for `/`, `/demo` and `/start`, and `ward.html` is for every ward page and booking link, so members never see the pitch to leaders. `vercel.json` picks which. `public/home-preview.png` is the landing page's message and globe without the headline, which is already the title. Remake it when they change.
- Anyone can start a ward at `/start` (`POST /api/wards`). It's never `listed` or `texting` until Tyler says so, and nothing about it is checked, so don't treat its name as real.

## Adding an endpoint

1. Add it to `Api` in `shared/contract.ts`, and its input to `shared/inputs.ts`.
2. Register it with `publicRoute` or `leaderRoute` from `server/route.ts`. Never use `app.get` and friends directly.
3. Routes a service calls (Bird, the daily job) use `rawRoute`, which needs its own check of who is calling.
4. A new public endpoint also goes in the list in `tests/access.test.ts`. That is deliberate: stop and ask whether the public should have it.
5. Call it with `api()` or `useApi()`. Show loading and errors with `<Load>`, and give it a `skeleton`.

## Privacy rules

- Public responses never include private leader contacts, private event locations, apartments, who joined a date night or ride, who sent a photo, or manage tokens. `tests/privacy.test.ts` checks this. Extend it when you add a public field.
- `leaders` holds every calling, and the public sees only `listed` ones. `publicLeader()` names each field it sends, so a new column stays private.
- Surveys and photos from the public wait for a leader's approval.
- A ward chooses what its survey asks at `/portal/survey` (`shared/survey.ts`, `server/survey.ts`): `settings.survey_off` holds the built-in questions it turned off, and `survey_questions` its own. `GET /api/survey` is public, so it never includes answers. Each answer is saved with the question's words, so editing or deleting a question never changes what someone said.
- Only the bishopric role sees appointment notes, because notes to the bishop are confidential. Secretaries see that a note exists. The server leaves it out, so never rely on hiding it on screen.
- An Elders Quorum or Relief Society presidency sees only its own leaders, members, lists and texts. The `presidencyOf(user.role)` check goes in every route that uses `appointments`, `schedules` or `messages`, with the filters in `server/presidency.ts`. Never show them that someone has met with the bishop. `tests/presidencies.test.ts` tries each route with someone else's id, so add new ones there.
- Each text saves the presidency it belongs to in `organization`. Wards share four numbers (`NUMBER_GROUPS` in `shared/texting.ts`, saved in `text_numbers`), and the one someone texts decides whose reply it is. Never label one "Bishop" or "Bishopric". Pass it to `sendText()`, and leave it null for the bishopric. `sendText()` adds the words around a message with `wholeText()` in `shared/texting.ts`: who it's from ("Orchard 7th RS:"), the leader's name on their own words, how to save the number in the first text, and how to stop about once a month. Don't write those into a message. Pass `talking` when a leader is typing in a conversation, where only their words go.
- A conversation is one phone and one of the four numbers (`text_threads.number_group`), so each group's texts stay apart. `canOpenInbox()` says who can open it, and the routes filter with `ownThreads()`. A phone that members share belongs to none of them, and shows as "Sam or Alex" (`sharedNames()`).
- A conversation can be assigned, and marked done up to the newest text the leader saw, so a later one opens it again. `text_log` keeps who opened it (once an hour) and who wrote in it.
- Leaders who turn on alerts get a text when someone replies (`server/alerts.ts`). It never quotes the reply. It goes to one person who can open that reply: whoever the conversation is assigned to, the sender, the appointment's leader, or their group's backup. `isQuickAnswer()` skips a "thanks". One leader gets at most one every 30 minutes, and one per conversation until they open it. A leader who answers the alert itself is told to use the link, and that text isn't saved. Alerts aren't in `text_messages`, so they never show in the inbox.
- Only members agree to texts, on `/<ward>/texts`, after entering a code we text them (`server/phones.ts`, `server/signups.ts`). There's no other way in: not a survey, a booking, an import or a leader. Consent goes with the phone, never the member's row. `text_consents` keeps what they saw, forever. The old `text_consent_*` columns mean nothing now.
- Someone can turn off a number or a kind of text (`TEXT_CATEGORIES`). `whyNotNow()` in `server/texting.ts` checks the ward, STOP, the sign-up and what they turned off, as each text goes. Every text needs a `category`. Null is only for what everyone gets, like the welcome. Someone who texted us can be answered even with direct messages off, but not after they leave (`whyNoReply()`).
- Never tell someone who types a phone whether it's signed up or replied STOP. Asking for a code and booking give the same answer either way.
- `server/routing.ts` decides which ward a text to us is for. It goes by `text_signups` in approved wards, never by `members`. Someone in two wards is asked, and the text waits in `text_held` until they answer. A stranger gets one answer that names no ward. Never guess.
- STOP, START, SETTINGS and requests like "please stop texting me" (`asksToStop()`) are handled before routing. Bird answers STOP, START and HELP, so we don't.
- Importing a CSV (`shared/memberImport.ts`) never sets consent and never changes someone already listed. The page and the server both match people with `matchMembers()`, and columns we don't use stay in the browser.
- Texts are really sent only when `LIVE_SMS_ENABLED` is `test` (just `TEXTING_TEST_NUMBERS`) or `on` (everyone, and only on the real site). Check `canText()` or `whyNotInTest()` in `server/sms.ts`, not just `textingMode()`. Never turn it on without Tyler.
- Send texts to members only through `server/texting.ts`. (Codes, alerts and our automatic answers use `sendSms()`, because they aren't in any ward's inbox.) It refuses people who stopped that number, saves each text before sending it, and never sends one twice. Texts never say what an appointment is for, except the approved tithing and ministering invitations.
- The words the ward starts from are in `shared/templates.ts`. Carriers approve them, so raise a template's `version` when you change it, and keep it to one text (`tests/templates.test.ts`). Leaders pick from one Template menu, where each appointment type is its own choice. `templateForType()` gives its words, and `prepare()` refuses words that don't match what the link books (`fitsType()`). Each text saves its template, version, and whether a leader edited it. `prepare()` in `server/writing.ts` checks everything a leader writes: links only to this site, at most 3 texts, and the blanks. It fills in dates itself, so an unedited template can't carry other words. `FREEFORM_SMS_ENABLED=off` leaves only unedited templates, and `mayGo()` checks it again as each text goes.
- Links in texts are short: `/s/` and 11 characters, made by `shortLink()` in `server/links.ts`. Each opens one ward page until it expires, and never does anything by itself. Its path can hold a private link's secret, so never log it. A wrong or expired one goes to `/ended`, which is all it says.
- STOP is per number, and covers every ward, because they share the numbers (`text_stops`). `setOptOut()` goes by when it was sent, because webhooks arrive late and out of order. Only the first text from each number asks them to save it.
- `server/bird.ts` is the only file that knows Bird, and `sendSms()` in `server/sms.ts` is the only way to it. When an answer is lost, it asks once more with the same key, and then the text is `unknown` and never sent again. Bird can't schedule, so a text for later is saved as `waiting`, and `server/queue.ts` sends it. That job runs every 10 minutes, not more often, because each run wakes the database and costs money. It doesn't touch the database while texting is off.
- `tests/bird.ts` stands in for Bird and follows its docs. Use it for any test about texts.
- The site's owner can pause everything, a number, a ward or a leader at `/portal/text-safety` (`server/pauses.ts`). A pause holds waiting texts, which go once it ends if they aren't too late. `sendSms()` checks it for every text, and `sendText()` before saving one. Call `whyHeld()` first in a new route that sends, so a leader hears why. It also applies `DAY_LIMITS`, which count only what leaders send, never reminders.
- Someone can report a text on the texts page. Only the site's owner sees reports: never tell a ward one was made. The page lists their recent texts by number and time, never the words, because a phone can have a new owner.
- `checkForSpikes()` in `server/safety.ts` runs with the sending job. It texts `SITE_OWNER_MOBILE` when many of a ward's texts fail or many people stop, at most once a day for each. Those texts never name a person or quote a text.
- Texts to a list go through `server/outreach.ts`, in batches the page asks for, or the job for lists that repeat. Keep the unique `recipient_id` on `text_messages`: it's what guarantees one text per person. Consent and STOP are checked again as each text goes, and lists only go between 9 AM and 8 PM.
- A list can repeat every few months (`outreach_repeats`, `server/repeats.ts`). It saves a rule for who gets it, not names, and `whoGetsRepeat()` applies it each time. The job at `/api/cron/lists` makes an ordinary list and sends it through `sendBatch()`, so consent, STOP and hours are checked as usual. Moving `next_on` in the same statement is what stops a list being made twice. It waits while nobody has open times. A leader can choose the next date, and later ones are counted from `starts_on`, which `repeatStart()` sets. `week` makes it a weekday, like the first Sunday, instead of the same day of the month. Editing one opens the page it was written on (`Compose`), and it stays with its presidency.
- Pictures and videos people text stay with Bird for 30 days. We save only their ids and types. `/api/portal/texts/:id/media` gets them for whoever can read that text, and passes on only the types in `SHOWN` (`server/bird.ts`). Never give the page Bird's address or save the files.
- A booking link from a list (`/b/<token>`) shows a first name and the appointment type, and nothing else about the member. A leader can turn off all of a list's links (`outreach.links_off`).
- Don't log request bodies or member details, and don't put real people's details in tests.

## Email

- `sendMail()` in `server/mail.ts` is the only way to Resend, and `server/email-layout.ts` is the only design. Locally, without `MAIL_FROM`, emails are printed in the terminal. Previews never send.
- We only email leaders about their own account. Members have no accounts and get no email.
- No temporary passwords. A leader adds an account, then sends an invite as its own step. The emailed link (`server/password-links.ts`) lets someone choose a password, which also proves the email is theirs. It works once, only its hash is saved, and its secret stays after the `#` in the address.
- `mustChangePassword` also means "hasn't set up their account yet". Google sign-in and the link both clear it.
- Asking for a link never says whether the email has an account. Anyone can start a ward, so keep the limits on invites, and keep names that look like links out of emails (`plain()`).

## Callings

- A `leaders` row belongs to one person. Replace someone with `release()` in `server/callings.ts`, which makes a new vacant row and ends the account linked to it (`portal_users.released_at`). They're signed out at once, and only the bishopric can let them back in. Never put a new person's name or `memberId` on a filled row, or they get the last one's appointments, hours and calendar.
- A vacant calling is named `VACANT` ("TBD"). Check with `isVacant()`.
- `area` only sorts the list. `organization` gives a presidency's accounts access, and only the bishopric sets it.
- `members.calling` isn't used. Read callings with `callingsByMember()`.
- Menus for choosing a leader use `isWardLeader()`, so they leave out teachers and committee members.
- Never save callings that are only being considered. Those stay in the Church's own system.

## Leaders' calendars

- `server/calendars.ts` syncs, `server/google.ts` talks to Google, `server/after.ts` runs work after the answer is sent. The site is right about appointments, and a leader's calendar is right about the rest of their life. Nothing changed in Google comes back.
- Events say only what's in `shared/calendars.ts`. Never add a name, an appointment type, a note or a place. Read only when someone is busy, never what they're doing, and never show busy times to the public.
- Change appointments through routes that call `appointmentChanged()`, which updates calendars too. Syncing compares instead of being told what changed, so a missed one catches up later.
- Google's tokens are sealed with `server/seal.ts`, and a calendar link is saved only as a hash. Never log or return either.
- Never let Google being slow or down stop a booking.

## Database

- Neon's HTTP driver has no transactions. When several writes must succeed together, use one SQL statement (see saving hours in `server/routes/schedules.ts`).
- Never edit a migration that has been applied. Read generated SQL before running it, especially for drops and type changes.
- Local work uses its own Neon project, `lds-ward-local`, with made-up people. `LOCAL_DATABASE_HOST` in `.env` is what lets scripts change it. Never set it to the real host, and never copy real data there.
- Deploying migrates the real database: GitHub runs `check`, then `db:migrate`, then puts the site up. Don't migrate it by hand.
- The old code runs on the new database for a minute, so every migration must work with both. Add a column in one deploy, and drop or rename the old one in a later deploy. Try one that changes existing rows on a Neon branch of the real database first.

## Interface

- Pages use `components/ui`, not raw `<button>`, `<input>`, `<form>` or `<a>`. Lint enforces it.
- Never underline links or buttons, even on hover. A link is a button:
  - `ArrowLink` goes somewhere else: another site, a map, or another page ("Full calendar"). It's a ghost button with an up-right arrow. Don't add the arrow by hand.
  - `ButtonLink` is for a page's main action (`primary`), or going back, calling and downloading (`ghost` or `secondary`, with an icon that says what it does). `to` is a page on this site, `href` is anything else.
  - `ghost` and `ghostDanger` are for small actions beside an item, like Edit and Delete. Add `-ml-3` to line one up with the text above it.
  - Put a link after a sentence, not inside it.
- Use color tokens (`text-muted`, `bg-primary`), not hex values. `gold` is for navy backgrounds or decoration; use `gold-deep` for text on pale ones. `tests/contrast.test.ts` checks the pairs.
- Pages fade in on their own: `src/index.css` animates every `<main>`, and `<Load>` fades in what it loads. Don't add page animations by hand. For anything else, use `motion-safe:animate-fade-in`.
- Never show "Loading…" text. While data loads, show a skeleton the same shape as the real thing, built from `Skeleton`, `SkeletonBox`, `SkeletonText` and `SkeletonList`. When you change a layout, change its skeleton too.
- Skeleton only what the data changes. Titles, descriptions, labels, headings and forms go outside `<Load>`, so they show at once and never move.
- Use `Spinner`, centered, only when the shape isn't known yet, like a page that is still downloading.
- Pages use `Page` or the portal's `Section`. Only something that works like an app, like the inbox, uses `FullPage`, which fills the screen edge to edge with no footer.
- `/design` on the dev server shows every shared component. Add new ones there.
- `src/lib/nav.ts` holds the member and leader menus. A new page goes there, or in another item's `also`.
- Adding or editing anything opens a side panel, never a form in the page. Use `add` on the portal's `Section`, `edit` on `ListItem`, `PanelCard` for a card that looks like a `LinkCard`, or `PanelButton` anywhere else, with a `Form` inside. The form puts Cancel and its save button in a bar fixed to the bottom, closes the panel once it saves, and asks before discarding changes. Lay fields out in one column. Only a page that is nothing but a form, like the survey, shows it on the page.
- Dialogs open with `useDialog()` inside a `DialogLayer`, never `showModal()` directly, so they stay inside the demo's phone (`DialogHostContext`) and cover the window everywhere else.
- `SidePanel` also shows details, like a day on the calendar. Anything that opens a layer of its own inside one needs `useDropdownContainer()`, or it ends up behind the panel.
- Every photo and video is a `MediaButton`, never a raw `<img>` or `<video>`, so clicking it opens the `Lightbox`. Pass the ones beside it as `items`, so people can go between them. Icons and logos are the exception.
- `/calendar` and `/portal/calendar` are the same `Calendar` component, which works like Google Calendar. The public one leaves out `onDraw` and `onMove`, so it's only for looking. On phones the ward's bar is left out (`hideWardBar`), the toolbar is one row of icons (`phoneIconClass`), the title opens a month, and swiping changes the days. The views are in `src/components/calendar/`, drawing and dragging in `src/lib/useCalendarDrag.ts`, and the time math in `src/lib/calendarGrid.ts`. A finger has to hold before it drags, so swiping still scrolls.
- Booking asks one question at a time (`TimePicker`, `BookingSteps`): what for, who with, a day in a month, a time, then details. `nextStep()` in `src/lib/timeChoice.ts` decides what's next, and `useTimeChoice()` keeps the choice in the browser's history so Back works, and out of the address.
- Drop-downs: `Select` for a few choices, `MultiSelect` for filtering by several of them, `Combobox` for a list worth searching, `SearchMenu` for a button that opens a searchable list and saves the choice right away, with optional details on hover, `SuggestField` for text with suggestions, `DropdownMenu` for actions. Never a native `<select>`. Import them from `components/ui/dropdowns`, and only on pages that `App.tsx` loads lazily, because they're a big download. Load those with `lazyPage()`, never React's `lazy`: it reloads a tab left open from before a deployment, whose files are gone.
- Icons come from `lucide-react`. An icon-only button needs an `aria-label`.
- Anything that deletes uses `ConfirmButton` and names what will be deleted.
- Dates are `YYYY-MM-DD` strings in Mountain Time. Format them with `src/lib/dates.ts`; don't call `new Date('2027-01-05')`.
- `vercel.json` sets a strict Content-Security-Policy. Inline styles, scripts and outside images are blocked. `npm run build && npm run preview` applies the same headers.
