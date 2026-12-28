# Callings

**Status:** Live since 2026-12-24.

One list of every calling in the ward. Each one is held by someone or vacant. The Ward leaders page, the member list and the inbox all read from it, so a change is made once.

## Today

- `leaders` has the callings shown on the public page. `members.calling` is separate text. Nothing connects them, so a change has to be made twice.
- A calling nobody holds is a leader named "TBD".
- You can't see which callings are vacant, or which members don't have one.
- To replace a leader, people type a new name over the old one. The new person then takes over the old one's appointments, hours and calendar.

## Decisions

| Question | Decision |
| --- | --- |
| Where do callings live? | In `leaders`, which becomes every calling and not only the public ones. A second table would mean copying names and callings between the two. |
| Which ones are public? | Only those marked `listed`. Today's leaders stay public. New callings start private. |
| Who holds a calling? | A member from the list, or a typed name for someone who isn't on it, like a bishop from a family ward. |
| Can someone have several callings? | Yes. Each is its own row. |
| How is someone replaced? | Release them, which leaves the calling vacant, then fill it. You can't put a new person over an old one. |
| Who can change callings? | The same people as today: the bishopric and clerks (`leaders`). Anyone with `members` sees them in the member list. |
| Do we track who is being considered? | No. See "Left out on purpose". |

## Database

`leaders` gains:

| Column | What it's for |
| --- | --- |
| `member_id` | The member who holds it. Empty for a typed name or a vacant calling. |
| `area` | Where it's shown in the list: bishopric and clerks, Elders Quorum, Relief Society, Sunday School, and so on. It gives nobody access to anything. |
| `listed` | Whether the public Ward leaders page shows it. |
| `since` | When they were sustained. Optional. |

- **`area` isn't `organization`.** `organization` is the presidency, and lets that presidency's accounts see the leader's appointments. Only the bishopric sets it, as today.
- **A vacant calling is still named "TBD"**, so the site keeps working while the migration runs. The portal says "Vacant."
- **`members.calling` is no longer read.** `npm run callings:move` turns each one into a calling. The column is dropped in a later release, because the live site still reads it during the deploy.

### Moving today's data

1. Today's leaders become `listed`. Their area comes from their presidency, or from words like "Bishop" and "Clerk" in the calling.
2. A leader is linked to a member only when the name matches and so does the phone, email or calling. A shared name isn't enough: a bishop and a member could both be Sam Lee.
3. Each member's typed calling becomes a private calling they hold, unless a leader linked to them already has it. This is a separate command, run after the deploy. The old code doesn't know about `listed`, so it would show these callings to the public.

## Rules the server keeps

- **Filling:** only a vacant calling can be given to someone. If two leaders fill it at once, the second is told that it changed.
- **Linking:** a typed name can be linked to a member once, when they're the same person. The name then follows the member list.
- **Releasing:** one statement removes the old row and adds a vacant one with the same calling, area, order and presidency. The next person starts with no appointments, hours, phone, email or bio. Past appointments keep the name of who held them.
- **Upcoming appointments stop a release**, until they're moved or cancelled. Otherwise someone would arrive to meet a person who isn't there.
- **A vacant calling** can't show contact details.
- **Renaming a member** renames their callings.
- **Deleting a member** releases them from their callings, with the same rule about upcoming appointments.
- **Importing a CSV** adds each new member's calling as a private one, or links them to a leader with the same name and calling. Someone who can't change callings can't import them either.
- **Portal accounts aren't touched.** The page reminds you to remove the account.

## Privacy

- `GET /api/leaders` and `GET /api/home` send only `listed` callings, and name the fields they send. A new column stays private unless someone adds it.
- `member_id`, `since` and `area` are never public.
- A presidency's view doesn't change. It doesn't see members' callings.
- Appointments, schedules and accounts offer only leaders who are on the public page, in a presidency, or already take appointments. That keeps a teacher out of those menus.

## Pages

**Leaders and callings** (`/portal/leaders`)

- Every calling, grouped by area, with who holds it and since when.
- Filters for vacant and public, with counts. Search by name or calling.
- Someone's calling has Edit and Release. A vacant one has Fill and Delete.
- The form asks for the calling, area and who. Contact details, bio and home page appear when it's on the public page.

**Members**

- Each person's callings come from the list. The form no longer has a Calling field.
- A filter for people with and without a calling.

**Ward leaders** (`/callings`) looks the same as today.

## Left out on purpose

- **Callings being considered, extended, or declined.** The General Handbook (38.8.32) says leaders shouldn't store confidential Church information outside Church systems. Keep these in LCR.
- **Who used to hold a calling.** LCR has it.
- **Syncing with LCR.** We decided against it.

## Later

- Text people by calling, like every teacher. It needs a new filter in Text a list.
- Add the usual callings to a new ward, all vacant.
- Drop `members.calling`.

## Done when

- Tests cover each rule above, the migration, two wards, and what the public sees.
- `npm run check` passes.
- Adding, filling, linking, releasing and deleting have been tried in the browser, on a phone size too.

## Putting it live

1. Run the migration on the Neon `preview` branch, then on production. The live site keeps working in between.
2. Deploy.
3. Run `npm run callings:move -- --hosted`, and not before the deploy. Until then, members' old callings don't show.
4. **Going back to the old code would show every calling's name on the public page**, because it doesn't know about `listed`. Fix forward instead.
