# lds-ward

The code behind [ldsward.app](https://ldsward.app). It’s independent: it isn’t an official website of The Church of Jesus Christ of Latter-day Saints, and the Church doesn’t sponsor it.

One site for any number of wards, each at its own address, like `/provo-ysa-172`. Each has a calendar, appointments, sacrament program, survey and signups, plus a portal for ward leaders.

## Local setup

You need Node 24 and a free [Neon](https://neon.com) account.

1. In Neon, create your own project just for local work. Never use a branch of the real one, because a branch copies real members.
2. Run `cp .env.example .env`.
3. In `.env`, put the project's connection string in `DATABASE_URL`, and the host from it (the part between `@` and the next `/`) in `LOCAL_DATABASE_HOST`. That tells scripts they may change and erase this database, so never put the real one's host there.
4. Install, create the tables with made-up data, and start the site:

```bash
npm install
npm run setup
npm run dev
```

- Site: http://localhost:5173
- API: http://localhost:3001
- Portal: http://localhost:5173/provo-ysa-172/portal, with the emails and password from your `.env`

Seeding only fills an empty database. `npm run db:seed -- --reset` erases your local database and starts over.

## Checks

`npm run check` runs types, lint, tests, the migration check and a build. GitHub runs it on every pull request.

## Roles

| Role | Can work on |
| --- | --- |
| Bishopric | Everything, including accounts and notes to the bishop |
| Executive secretaries | Messages, appointments, schedules, members, calendar, announcements and Sunday programs. They can’t read notes to the bishop. |
| Elders Quorum presidency, Relief Society presidency | Appointments, schedules, lists and texts for their own presidency. They can’t read notes. |
| Clerks | Everything except messages, appointments, schedules and accounts |
| Activities and committees | Calendar, announcements, photos and signups |

Give each person their own account under Portal accounts, then choose **Send invite**. The email has a link, good for 7 days, where they choose a password or continue with Google. Anyone who loses it, or forgets their password, can get a new link from the sign-in page.

## Wards

Each ward's members, leaders, appointments and photos belong to that ward alone. An account works in one ward.

The front page, `/`, sells texting, booking links and calendar sync, and leads to `/start`, where a ward can sign itself up. Its site works right away, but it isn't on the front page's list, because anyone could make up a ward. To put one there once you know it's real, set `listed` on its row in `wards`.

`/demo` lets a leader try texting and booking in a made-up ward. It runs in the browser, so nothing is saved or sent.

To add a ward yourself, run this and it lists what it needs:

```bash
npm run ward:add
```

It prints a temporary password for the ward's first leader, who fills in the rest from the portal. To change a ward's address, run `npm run ward:rename -- <old> <new>`. Old links keep working. Both use the database in `DATABASE_URL`.

A ward can text once the site's owner approves it. Its leaders ask under **Settings**, and the owner answers under **Wards that text** in the portal.

Under **Texting safety**, the owner can pause all texts, one number, one ward or one leader, see how each ward's last 24 hours went, and read what members report. A leader can send 600 texts in 24 hours, and a ward 1,500, not counting automatic ones.

Addresses from before there were several wards, like `/calendar`, go to the 172nd.

## Changing the database

1. Edit `server/schema.ts`.
2. Run `npm run db:generate -- --name what_changed` and read the SQL it writes in `drizzle/`.
3. Run `npm run db:migrate`.

4. Push to `main`. GitHub runs every check, then the new migrations on the real database, and then the site goes live. If anything fails, the site stays as it was, and a failed migration changes nothing.

For a minute, the old code runs on the new database. So a migration has to work with both: add a column in one deploy, and drop or rename the old one in a later deploy. Try one that changes existing rows on a Neon branch of the real database first, then delete the branch.

Previews don't migrate, so one that needs a new column shows errors until you run the migration on the preview branch yourself:

```bash
DATABASE_URL='postgresql://...' npm run db:migrate -- --hosted
```

A database made before migrations existed is recognized and upgraded. That upgrade also gives existing accounts full access, asks accounts that share a password to choose a new one, and hides the phone and email of leaders who aren't on the home page.

## Hosting

1. Create a Neon project and copy the pooled connection string.
2. Create the tables and the first accounts. The password needs at least 12 characters.

```bash
DATABASE_URL='postgresql://...' npm run db:migrate -- --hosted
DATABASE_URL='postgresql://...' PORTAL_ADMIN_EMAIL='...' PORTAL_ADMIN_EMAIL_2='...' PORTAL_ADMIN_PASSWORD='...' npm run db:seed
```

3. In Cloudflare, add the domain, give it and `www` a DNS record with the proxy on, and turn on the Workers Paid plan, because checking a password takes more time than the free plan allows. Create a private R2 bucket for photos. Put your account, domain and bucket in `wrangler.jsonc`.
4. Enter each secret listed under `production` in `wrangler.jsonc` with `npx wrangler secret put <name> --env production`. A deploy stops if one is missing. Changing `CONNECTION_ENCRYPTION_KEY` later makes leaders connect their calendars again.
5. On GitHub, create an environment named `production` that only `main` can use. Add the secrets `DATABASE_URL` and `CLOUDFLARE_API_TOKEN` to it, and set the repository variable `CLOUDFLARE_DEPLOYS` to `on`. From then on, each push to `main` is checked, migrates the database and goes live.

To try it somewhere else first:

- `npm run worker` runs the built site in Cloudflare's runtime on your computer, with the database in `.env`.
- `npm run worker:preview` runs every check, then puts a copy on the internet. It needs its own database with made-up people: `npx wrangler secret put DATABASE_URL --env preview`. It never texts anyone or changes a real calendar. Set the secret before the first deploy, because the code connects to the database as it starts.

The site was on Vercel until December 29, 2026. Its last copy there stays for about a week in case we have to switch back, with no new deploys and no jobs.

## Texting

Texts go through [Bird](https://bird.com). Until it's set up, the site works as usual: locally, texts are saved and marked "Not really sent", and the real site doesn't offer them.

Every ward shares four numbers: Executive Secretary, Elders Quorum, Relief Society and Ward. The number someone texts decides who reads it. STOP to one number stops only that one, for every ward.

Members sign themselves up at `/<ward>/texts`. They enter a code we text them, agree, and choose which numbers and kinds of texts they want. Nobody else can sign them up. A text goes to the ward its phone signed up in, and someone in two wards is asked which one. On your computer, the page shows the code instead of texting it.

1. In Bird, verify the business, register the brand and a 10DLC campaign, turn on texting to the United States, and buy four numbers.
2. Add a webhook to `https://<your site>/api/bird/webhook` for every `sms.` event and `sms_suppression.created`.
3. Save the numbers: `npm run text:numbers -- executive_secretary=801-555-0100 elders_quorum=801-555-0101 relief_society=801-555-0102 ward=801-555-0103`. Without any, it lists the ones saved. Add `--hosted` for a database that isn't on your computer.
4. Set these on the Worker, with `LIVE_SMS_ENABLED` as `test` first:

| Setting | What it is |
| --- | --- |
| `APP_URL` | The site's address, like `https://example.org`. Links in texts start with it. |
| `BIRD_API_KEY` | From Bird. Starts with `bk_us1_` or `bk_eu1_`. |
| `BIRD_WEBHOOK_SECRET` | From the webhook in Bird. Starts with `whsec_`. |
| `LIVE_SMS_ENABLED` | `off`, `test` (only the test numbers get texts) or `on` (everyone). Anything else means off. |
| `FREEFORM_SMS_ENABLED` | Leave it empty to let leaders write their own words. `off` allows only the ready-made messages. |
| `SITE_OWNER_MOBILE` | The site owner's phone. It gets a text when a member reports one, or when many of a ward's texts fail or many people stop. |
| `TEXTING_TEST_NUMBERS` | The numbers `test` allows, separated by commas |

Only the real site can text everyone. While it says `test`, it refuses every other number and the public booking page doesn’t offer texts. Anywhere else, texts to other numbers are saved but not sent.

The jobs, in `worker/index.ts`:

- **Every 10 minutes** it sends reminders and anything Bird was too busy for, and looks for wards whose texts are failing or being stopped. It isn't every minute because each run wakes the database, which costs money while it's awake. A reminder can be up to 10 minutes late. While texting is off, it does nothing.
- **Daily** it adds missing reminders, syncs leaders' calendars, and deletes old texts and notes.
- **Around noon in Utah** it sends lists that repeat, because lists only go out between 9 AM and 8 PM. Running it by hand really sends any that are due.

## Callings

**Leaders and callings** has every calling in the ward and who holds it. The public sees only the ones marked for the Ward leaders page. Clerks and the bishopric change them, and everyone who works with members sees them in the member list.

To replace someone, release them and then fill the calling. That way the new person doesn't get the last one's appointments, hours or contact details. Anyone with upcoming appointments has to have them moved or cancelled first. If their portal account says which leader they are, releasing them signs them out and ends it. The bishopric can let them back in under **Portal accounts**, and has to remove any account that isn't linked to a leader.

Callings used to be typed on each member. After deploying the code for this, and not before, run this once to move them:

```bash
DATABASE_URL='postgresql://...' npm run callings:move -- --hosted
```

## Presidencies

Elders Quorum and Relief Society presidencies can run their own schedules, lists and texts. The bishopric and secretaries still see everything. To set one up, someone in the bishopric:

1. Adds each member of the presidency under **Leaders and callings**, shows them on the Ward leaders page, and chooses their presidency.
2. Gives them an account under **Portal accounts** with the presidency's role, and chooses which leader they are.
3. Adds an appointment type for that presidency under **Schedules**, like "Elders Quorum ministering interview," once the leaders take appointments. One type can't mix a presidency with other leaders.

They can text only members whose organization is set under **Members**. Each group has its own number, and each text starts with the ward and group it's from, like "Orchard 7th RS:". The first one also asks them to save the number under that name. A reply goes to the group whose number it came to, in that group's own inbox. The bishopric and executive secretaries can open all four inboxes. A conversation can be assigned to a leader, and marked done until the member texts again.

## Signing in with Google

Leaders whose account uses their Google email can sign in with it. The button shows once the Google settings under [Leaders' calendars](#leaders-calendars) are in place. The OAuth client also needs the redirect address `https://<your site>/api/portal/google/callback`.

`SITE_OWNER_EMAIL` is the Google account of whoever runs the site. Signed in with Google, it opens every ward's portal, with everything but the notes people write to their leaders. Each ward it opens lists it under Portal accounts as "Site owner". Separate several people's emails with commas. They share that account. Taking an email out ends its sessions.

## Email

Invites and password links go through [Resend](https://resend.com). Until it's set up, the real site can't send them, and leaders can still sign in with Google. On your computer, emails are printed in the terminal. A preview never sends any.

1. In Resend, add the site's domain and put the DNS records it lists in Cloudflare. Leave click and open tracking off.
2. Put the sender's address, on that domain, in `MAIL_FROM` in `wrangler.jsonc`.
3. Run `npx wrangler secret put RESEND_API_KEY --env production`.

## Leaders' calendars

Leaders open **Your calendar** in the portal. First, match each account to its leader under **Portal accounts**. The private link for Apple Calendar and Outlook only needs `APP_URL`. Google Calendar needs this once:

1. In Google Cloud, create a project for the ward and enable the **Google Calendar API**.
2. Set up the consent screen as **External**. Add the scopes `calendar.app.created`, `calendar.freebusy` and `userinfo.email`.
3. Create an OAuth client of type **Web application** with the redirect address `https://<your site>/api/calendar/google/callback`.
4. Publish the app to **In production**. In "Testing," Google disconnects everyone after 7 days. Until Google verifies the app, leaders may see a warning screen.
5. Add these with `npx wrangler secret put <name> --env production`:

| Setting | What it is |
| --- | --- |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From the OAuth client |
| `CONNECTION_ENCRYPTION_KEY` | Encrypts Google's tokens. Make it with `openssl rand -base64 32`. If it changes, leaders have to connect again. |

Without these, **Connect** adds a test account locally, and the real site offers only the private link. To try real Google locally, use your own client and key in `.env`, with the redirect address `http://localhost:5173/api/calendar/google/callback`.

## Good to know

- Photos are stored in `uploads/` locally and in Cloudflare R2 when hosted. The limit is 4 MB, and the site shrinks large photos before sending them.
- Members book from each leader's hours under Schedules, 12 hours to 28 days ahead.
- People who sign up for texts get a confirmation, reminders a day and an hour before, and a text if the appointment moves or is cancelled. Leaders have to tell everyone else themselves.
- Leaders start a text from a ready-made message or write their own. Their own words are signed with their name, fit in 3 texts, and link only to this site.
- **Text a list** sends 20 at a time while the page is open. Closing it stops the list, and **Continue** picks up where it left off without texting anyone twice.
- Texts are deleted after 12 months, and notes to a leader 90 days after the appointment.
- Leaders can turn on **Your text alerts** to get a text when someone replies. It goes to whoever the conversation is assigned to, then whoever wrote the text, or whoever the appointment is with, and says who replied but not what they said. One person in each group can also take the alerts that belong to nobody else. Short answers like "thanks" don't send one.
- The site only emails leaders, about their own account.
- Come Follow Me links to the Church site. Lesson text isn't republished.

## Two photos aren't in this repo

`public/byu-sign.webp` and `public/temple.webp` on the 172nd's home page belong to their photographers, so git ignores them. Without them, the page leaves those pictures out. Add your own with the same names, about 612 × 448 and 1080 × 724.

## License

The code is under the [MIT License](LICENSE). It doesn't cover the photos in `public/` (`ward-hero.jpg` and `ward-preview.jpg`), or the names and trademarks of the Church, BYU or any ward. The packages it installs and the Google Fonts it loads (Fraunces and Source Sans 3, under the SIL Open Font License) keep their own licenses.

Never put real members' details in an issue, a pull request or a test.
