# Multiple wards on one site

**Status:** Live since 2026-12-24. Still open: what's under Later.

Each ward gets its own part of the site, like `ldsward.app/provo-ysa-172`. Its calendar, members, leaders, appointments and texts belong to it alone. Subdomains were considered and ruled out.

The addresses are the small part. The site assumes one ward everywhere: queries don't say which ward they're for, and a leader's role applies to all the data. Most of this plan is about keeping wards' data apart.

## Decisions

| Question | Decision |
| --- | --- |
| What does an address look like? | `/<ward>/<page>`, like `/provo-ysa-172/calendar`. The API uses `/api/wards/<ward>/…`. |
| What is a ward's short name? | Lowercase words, numbers and at least one hyphen. No page on the site has a hyphen in the first part of its address, so a ward can't collide with one. |
| How are wards kept apart? | One database. Every ward-owned row says which ward it belongs to, and every query asks for one ward. |
| Can one login work in several wards? | Not at first. Each account belongs to one ward. See Later. |
| Who can add a ward? | Anyone, at `/start`, or Tyler with a script. A ward that signs itself up works right away but isn't on the front page until Tyler marks it `listed`. No account can see every ward. |
| Can a new ward send texts? | Not at first. Texting stays with the 172nd until each ward can have its own number. |
| What happens to today's links? | They redirect to the 172nd. |
| Where can wards be? | Mountain Time only. `shared/time.ts` has one time zone for the whole site. |

## Addresses

| Address | What it does |
| --- | --- |
| `/provo-ysa-172` | The ward's home page |
| `/provo-ysa-172/appt`, `/provo-ysa-172/portal/members` | The same pages as today, inside a ward |
| `/` | A landing page: texting, booking links and calendar sync, a way to set up a ward, and links to the wards marked `listed` |
| `/calendar`, `/appt`, `/survey`, `/b/<token>` and every other address used today | Redirects to the same page in the 172nd |
| `/not-a-ward` | "We couldn't find that ward," with a link to the list of wards on `/` |

**In the app, use the router's `basename`.** `src/main.tsx` reads the ward from the address and passes it to `BrowserRouter`. Every `to="/calendar"` then points inside the ward without being changed, and so do the menus in `src/lib/nav.ts`. Going to a different ward is a full page load, so nothing from the last ward stays in memory.

These don't go through the router, so they need the ward added by hand:

- `BookingConfirmed.tsx` copies `window.location.origin + link`.
- `ErrorBoundary.tsx` links to `/` with `href`.
- `FollowCalendar.tsx` builds the calendar feed's address.
- The server builds links in `texting.ts` (change and book again), `outreach.ts` (booking links), `routes/outreach.ts` (test text), `calendars.ts` (event link) and `routes/calendars.ts` (coming back from Google). They should all use one `wardUrl(ward, path)` helper next to `appUrl()`.

**Redirects go in `vercel.json`**, one for each page in `App.tsx`, and temporary (307) rather than permanent so browsers don't remember them forever. The secret in `/appt/change#<token>` survives, because browsers carry the part after `#` through a redirect. The `no-referrer` header on `/b/(.*)` must also cover `/<ward>/b/(.*)`, or booking links could leak to other sites.

**Changing a ward's short name:** keep the old one in `ward_old_slugs`, redirect from it, and never give it to another ward.

## Database

### New tables

- `wards`: `id`, `slug` (unique), `texting` (off by default), `created_at`.
- `ward_old_slugs`: `slug` (primary key), `ward_id`.

`settings` becomes one row per ward. Its `id`, which is always 1 today, becomes the ward's id and points at `wards`. It also gains `short_name` ("172nd Ward") and `city`, which are fixed text in the code now.

### Which ward owns each row

Of the 35 tables:

- **29 get `ward_id`.** That includes child tables like `leader_hours` and `ride_signups`, so there's one rule to remember and the database can check it.
- **3 get it from their parent:** `google_calendars` and `calendar_feeds` from the account, `text_reads` from the account and conversation.
- **2 stay shared:** `sessions` and `rate_limits`.
- **`settings`** uses its own id, as above.

### Rules that change

| Today | With several wards |
| --- | --- |
| `appointment_types.slug` is unique | Unique within a ward |
| `text_threads.mobile` is unique | Unique within a ward |
| `text_opt_outs.mobile` is the key | Ward and number together, because STOP answers one ward's number |
| `portal_users.email` is unique | No change, because an account belongs to one ward |
| Private tokens are unique | No change |

### Let the database refuse mistakes

Links between ward-owned rows include the ward: `(ward_id, leader_id)` points at `leaders (ward_id, id)`. An appointment in one ward then can't be saved with another ward's leader, even if the code has a bug. Do this for links to `leaders`, `members`, `appointment_types`, `appointments`, `text_threads`, `outreach` and `portal_users`.

Where deleting a leader now blanks `leader_id`, it must blank only that column and leave `ward_id`. That needs `ON DELETE SET NULL (leader_id)`, written by hand in the migration. Our database is Postgres 17, which supports it.

### Two migrations, so nothing breaks in between

The live site keeps running while a migration is applied, so old code has to work with the new tables.

1. **Add.** Create `wards` with the 172nd as id 1. Add `ward_id` as `NOT NULL DEFAULT 1`. Add the new unique rules and links beside the old ones. Old code keeps working, and everything it saves goes to the 172nd.
2. **Tighten**, once the new code is live. Drop the default of 1 and the old unique rules. After that, forgetting the ward is an error instead of quietly saving to the 172nd.

**The second ward can't be added until step 2 is done.** Run each one on the Neon `preview` branch first, and prove step 1 in `tests/migrations.test.ts` with a database made before it.

## Server

### One place decides the ward

`publicRoute` and `leaderRoute` in `server/route.ts` add `/api/wards/:ward` to the address, look up the ward, and pass it to the handler. An unknown ward is a 404. The names in `shared/contract.ts` stay as they are, and `api()` adds the ward on the way out.

`leaderRoute` also checks that the account belongs to that ward, **before** it checks the role. A bishop in one ward is nobody in another.

Some endpoints have no ward in their address, so a new `siteRoute` registers them:

| Endpoint | How it knows the ward |
| --- | --- |
| Sign in, sign out, who am I, change password | The account |
| Coming back from Google, a leader's private calendar link | The account |
| `/api/uploads/:name` | The row that uses the photo |
| Twilio's two webhooks | The number or service that was texted |
| The daily job, health check | Neither has one |

`/api/calendar/ward.ics` must keep working for the 172nd forever, because people's calendar apps saved it. Other wards use `/api/wards/<ward>/calendar.ics`. Leave the event ids inside the file alone, or followers could see every event twice.

For one release, the old API addresses should also work and mean the 172nd. Otherwise someone who had a page open during the deploy gets errors when they press Book.

### Every query asks for one ward

There are about 115 routes and 240 queries. Helpers like the ones in `server/presidency.ts` keep the filter short: `inWard(events, ward)`. Presidency checks stay, and apply inside the ward.

These need more than a filter:

- **`canSee()` in `routes/public.ts`** checks only the role. It must check the ward too, or a leader in one ward could remove another ward's rides and date nights.
- **`/api/uploads/:name`** lets anyone with `members` open any photo that isn't in the gallery. It must find which ward's member or survey uses the photo, then check that ward.
- **`memberWith()`, `linkThread()` and `linkThreads()`** match people by phone number across the whole table. Someone could be in two wards' lists, so they must match within one.
- **`appointment_type_leaders`** is filled from ids the browser sends. Only this ward's leaders may match.
- **`settings` is read with `LIMIT 1`** in four places and saved with `id = 1` in another. Two of those put the ward's name or address into texts.
- **Booking, moving and cancelling by private link** find the appointment by token. The appointment must also belong to the ward in the address.
- **Public rate limits** count by network address. Wards share campus Wi-Fi, so count each ward separately. Sign-in limits stay shared, so nobody gets more guesses by switching wards.

The daily job already looks at all rows, so it covers every ward. Its slow steps, reminders and calendars, handle one item after another, so watch how long it takes as wards are added.

### Why not Postgres row-level security?

It would be a good second lock, but it needs each request to tell the database which ward it's for. Neon's HTTP driver keeps no session between queries, so every query would have to be wrapped. The links above and the tests below cover the likely mistakes for less work. Look at it again before the site has many wards.

## Accounts

- `portal_users` gets `ward_id`. Everything about roles and permissions stays the same.
- Signing in from the wrong ward's portal works, then takes the leader to their own ward.
- `GET /api/portal/me` also returns the account's ward, so the app shows the leader menu only there.
- Someone who moves wards is removed from the old one, then added to the new one.

## Texting

New wards start with texting off. Appointments, reminders on screen and everything else still work.

- `textingMode()`, `canText()` and `offersTexts()` take the ward, and answer "off" unless its `texting` is on.
- **The survey's texting box always shows today.** Hide it for wards without texting, so nobody agrees to texts that a ward can't send.
- `TEXT_CONSENT` names the 172nd. It has to use the ward's name, and must come out exactly the same for the 172nd, because carriers check that wording.
- Hide Messages and Text a list from the menu when texting is off.

Giving a second ward its own number is a separate project. Our registration covers one number and one campaign, so ask Twilio how to register several wards before designing it.

## Wording and looks

| Where | What names the 172nd or Provo |
| --- | --- |
| `Layout.tsx`, `src/lib/site.ts` | Header, page titles, footer |
| `LegalPages.tsx` | Terms and privacy |
| `HomePage.tsx` | "Provo, Utah," the Provo City Center Temple, BYU links and photos |
| `index.html` | Title and link preview |
| `manifest.webmanifest`, `favicon.svg` | App name and "172" icon |
| `server/seed.ts` | Name, address, leaders and the welcome letter |

- Names come from `settings`. Until they load, the header shows a skeleton.
- The links on the home page stay the same for every ward at first, except the temple, which becomes a setting.
- `index.html` gets a neutral title and icon. Link previews read it before the app runs, so they'll say "Ward site" for every ward until the server fills them in. See Later.
- The app manifest comes from the API for each ward, so a saved home screen icon opens the right one.

## Tests

- **`tests/wards.test.ts`** sets up two wards with matching data and walks the list of routes, like `tests/presidencies.test.ts` does. For each one it tries ward A's leader on ward B's address, and ward B's ids on ward A's address. Nothing may be returned or changed. A new route fails until it's covered.
- **A query check** watches the SQL each test runs, and fails if a query touches a ward-owned table without mentioning `ward_id`. The daily job and lookups by token are named exceptions.
- **`tests/privacy.test.ts`** checks that no public response from one ward holds anything from another.
- **Same phone number in both wards:** bookings, member matching and STOP stay separate.
- **Old links:** every page in `App.tsx` has a redirect in `vercel.json`.

`CLAUDE.md` needs the new rules too: every query asks for one ward, and new routes go in `tests/wards.test.ts`.

## Phases

The site stays live throughout, and each phase can be deployed with only the 172nd on it. Finish and commit the member import work first, because phase 2 changes the same files.

1. **Database.** The first migration, with its test. *Done when* the live site runs unchanged on the new tables.
2. **Server.** Ward addresses in the API, every query limited to one ward, and the two-ward tests. *Done when* `tests/wards.test.ts` passes for every route.
3. **Pages.** Ward addresses in the browser, redirects, and links in texts and calendars. *Done when* old links, a booking link and a change link from a real text all open the right page.
4. **Wording.** Names, legal pages, manifest and consent come from the ward. *Done when* a made-up test ward shows no trace of the 172nd.
5. **Second ward.** The second migration, then `npm run ward:add`, which creates the ward, its settings, its usual appointment types and one bishopric account with a temporary password. *Done when* one real ward has used it for a few Sundays.

Phase 2 is the largest and the riskiest. Phases 1 and 2 are worth doing only once a second ward has said yes.

## Later

- **Texting for each ward**, once Twilio answers.
- **One login for several wards**, for stake leaders. This needs care: a bishopric can set its accounts' passwords, so with shared logins, one ward could get into another by resetting one. Only the account's owner or Tyler should be able to reset a shared login.
- **Link previews** with each ward's name and photo.
- **Checking who signs up.** The site sends no email, so nobody confirms that an address is theirs or that a ward is real. That also means a leader who forgets their password needs another leader, or Tyler, to set a new one.
