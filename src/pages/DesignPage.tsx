import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  Church,
  HandHeart,
  House,
  Image,
  Phone,
  Plus,
  Search,
  Sparkles,
  UserRound,
  UserRoundPlus,
  UsersRound,
  X,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import EventCard, { EventCardSkeleton } from '../components/EventCard'
import {
  ActionButton,
  ArrowLink,
  Badge,
  Button,
  ButtonLink,
  Card,
  Composer,
  Checkbox,
  ConfirmButton,
  EmptyState,
  Form,
  LinkCard,
  List,
  ListItem,
  MediaButton,
  NavList,
  Notice,
  Page,
  PanelButton,
  PanelCard,
  Skeleton,
  SkeletonBox,
  SkeletonList,
  SkeletonText,
  Spinner,
  Switch,
  TextArea,
  TextField,
  type Media,
} from '../components/ui'
import sampleVideo from '../assets/sample-video.mp4'
import { Combobox, DropdownMenu, MultiSelect, SearchMenu, Select, SuggestField } from '../components/ui/dropdowns'
import { buttonClass } from '../components/ui/styles'
import { addDays } from '../lib/dates'
import { wardToday } from '../../shared/time.ts'

// Only on the dev server (see App.tsx). Shows the real components, so a change to one shows up here and on the site.

const pause = () => new Promise((resolve) => setTimeout(resolve, 800))

const colors = [
  { name: 'ink', use: 'Text', className: 'bg-ink' },
  { name: 'muted', use: 'Quiet text', className: 'bg-muted' },
  { name: 'primary', use: 'Buttons, links', className: 'bg-primary' },
  { name: 'danger', use: 'Deleting, errors', className: 'bg-danger' },
  { name: 'canvas', use: 'Page', className: 'bg-canvas' },
  { name: 'subtle', use: 'Fills', className: 'bg-subtle' },
  { name: 'edge', use: 'Hairlines', className: 'bg-edge' },
  { name: 'field', use: 'Around fields', className: 'bg-field' },
  { name: 'line', use: 'Empty checkboxes', className: 'bg-line' },
  { name: 'navy', use: 'Ward color', className: 'bg-navy' },
  { name: 'pine', use: 'Success, dates', className: 'bg-pine' },
  { name: 'gold', use: 'On navy only', className: 'bg-gold' },
  { name: 'gold-deep', use: 'Gold text', className: 'bg-gold-deep' },
]

const looks = {
  '--color-primary': [
    { label: 'Navy', value: '#1e3348' },
    { label: 'Black', value: '#18181b' },
    { label: 'Pine', value: '#2f5d50' },
  ],
  '--radius-control': [
    { label: 'Rounded', value: '0.75rem' },
    { label: 'Pill', value: '999px' },
    { label: 'Square', value: '0.375rem' },
  ],
  '--radius-card': [
    { label: 'Medium', value: '1rem' },
    { label: 'Large', value: '1.5rem' },
    { label: 'Small', value: '0.5rem' },
  ],
}
const lookTitles = { '--color-primary': 'Main color', '--radius-control': 'Buttons', '--radius-card': 'Cards' }

const sampleMedia: Media[] = [
  { src: '/ward-hero.jpg', alt: 'Ward members in front of the Maeser Building', caption: 'A photo with a caption' },
  { kind: 'video', src: sampleVideo, alt: 'A test pattern', caption: 'A video' },
  { src: '/home-preview.png', alt: 'The front page’s message and globe' },
]

/** Tries a different look on this tab. Reloading puts it back. */
function TryLooks() {
  const [chosen, setChosen] = useState<Record<string, string>>({})
  return (
    <Card className="mb-6 flex flex-wrap items-center gap-x-10 gap-y-4">
      {(Object.keys(looks) as (keyof typeof looks)[]).map((token) => (
        <div key={token} role="group" aria-label={lookTitles[token]} className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-sm font-semibold">{lookTitles[token]}</span>
          {looks[token].map(({ label, value }) => (
            <Button
              key={label}
              variant="chip"
              aria-pressed={(chosen[token] ?? looks[token][0].value) === value}
              onClick={() => {
                document.documentElement.style.setProperty(token, value)
                setChosen((c) => ({ ...c, [token]: value }))
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      ))}
      <p className="text-sm text-muted">Previews on this tab only. Reload to reset.</p>
    </Card>
  )
}

function PickSeveral() {
  const [value, setValue] = useState<string[]>([])
  return (
    <MultiSelect
      label="Pick several"
      hint="For filtering by a few choices."
      allLabel="All organizations"
      options={['Bishopric', 'Elders Quorum', 'Relief Society'].map((org) => ({ value: org, label: org }))}
      value={value}
      onChange={setValue}
    />
  )
}

/** Pages and <Load> do this on their own. This replays it. */
function FadeIn() {
  const [plays, setPlays] = useState(0)
  return (
    <>
      <p key={plays} className="rounded-card bg-subtle p-4 motion-safe:animate-fade-in">
        Every page fades in when it opens, and so does anything it loads.
      </p>
      <Button variant="soft" className="mt-4" onClick={() => setPlays((n) => n + 1)}>
        Play again
      </Button>
    </>
  )
}

function Specimen({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <Card className={`mb-6 break-inside-avoid ${className}`}>
      <h2 className="mb-4 text-xl">{title}</h2>
      {children}
    </Card>
  )
}

export default function DesignPage() {
  const [day] = useState(() => addDays(wardToday(), 1))
  const [filter, setFilter] = useState('All')
  const [time, setTime] = useState('4:00 PM')

  return (
    <Page title="Design system" intro="Every shared piece of the site, live." wide>
      <TryLooks />
      <div className="gap-6 md:columns-2 xl:columns-3">
        <Specimen title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>
              Book a time <ArrowRight aria-hidden className="size-4" />
            </Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="soft">Soft</Button>
            <Button variant="danger">Delete</Button>
            <Button disabled>Disabled</Button>
            <Button variant="icon" aria-label="Add">
              <Plus aria-hidden className="size-4.5" />
            </Button>
            <Button variant="icon" aria-label="Search">
              <Search aria-hidden className="size-4.5" />
            </Button>
          </div>
          <p className="mt-5 text-sm text-muted">Ghost buttons, for small actions beside an item.</p>
          <div className="mt-1 -ml-3 flex flex-wrap items-center gap-1">
            <Button variant="ghost">Edit</Button>
            <Button variant="ghostDanger">Delete</Button>
            <Button variant="ghost" disabled>
              Disabled
            </Button>
          </div>
        </Specimen>

        <Specimen title="Links">
          <p className="text-sm text-muted">Links are buttons, never underlined. An up-right arrow means it goes somewhere else.</p>
          <div className="mt-1 -ml-3 flex flex-wrap items-center gap-1">
            <ArrowLink to="/calendar">Full calendar</ArrowLink>
            <ArrowLink href="https://www.churchofjesuschrist.org/study">Open library</ArrowLink>
          </div>
          <p className="mt-4 text-sm text-muted">Going back, calling and downloading get their own icon.</p>
          <div className="mt-1 -ml-3 flex flex-wrap items-center gap-1">
            <ButtonLink variant="ghost" to="/activities">
              <ArrowLeft aria-hidden className="size-4 shrink-0" />
              Activities
            </ButtonLink>
            <ButtonLink variant="ghost" href="tel:801-555-0100">
              <Phone aria-hidden className="size-4 shrink-0" />
              Call
            </ButtonLink>
          </div>
        </Specimen>

        <Specimen title="Text">
          <p className="font-display text-4xl">Page title</p>
          <p className="mt-3 font-display text-2xl">Section title</p>
          <p className="mt-3 font-display text-xl">Card title</p>
          <p className="mt-3">Body text in Source Sans 3. Easy to read at any length.</p>
          <p className="mt-1 text-sm text-muted">Quiet text for details and hints.</p>
        </Specimen>

        <Specimen title="Form">
          <Form submitLabel="Save" onSave={pause}>
            <TextField label="Your name" name="name" placeholder="Alex Jensen" required />
            <Select
              label="Meeting with"
              name="with"
              options={[
                { value: 'bishop', label: 'Bishop' },
                { value: 'counselor', label: 'Counselor' },
              ]}
            />
            <TextField label="Date" name="date" type="date" hint="Mountain Time" />
            <TextArea label="Notes" name="notes" />
            <TextField label="Photo" name="photo" type="file" />
            <TextField label="Password" name="password" type="password" autoComplete="off" defaultValue="example password" />
          </Form>
        </Specimen>

        <Specimen title="Asking first">
          <ConfirmButton
            variant="primary"
            label="Text 64 people"
            title="Text 64 people now?"
            detail="This is a sample, so nothing is sent."
            confirmLabel="Send now"
            cancelLabel="Not yet"
            onConfirm={pause}
          />
        </Specimen>

        <Specimen title="Side panel">
          <p className="mb-4 text-sm text-muted">
            Adding and editing happen here. The buttons stay at the bottom, and closing asks first if something was typed.
          </p>
          <div className="flex flex-wrap gap-3">
            <PanelButton label="Add member">
              <Form submitLabel="Add member" onSave={pause}>
                <TextField label="Name" name="name" required />
                <Select
                  label="Role"
                  name="role"
                  options={[
                    { value: 'member', label: 'Member' },
                    { value: 'leader', label: 'Leader' },
                  ]}
                />
                <SuggestField label="Organization" name="organization" suggestions={['Bishopric', 'Institute', 'Relief Society']} />
                <TextArea label="Notes" name="notes" />
              </Form>
            </PanelButton>
            <PanelButton variant="secondary" label="Show details">
              <p>Without a form there’s no bar. Escape, the close button and clicking outside all close it.</p>
            </PanelButton>
          </div>
        </Specimen>

        <Specimen title="Photos and videos">
          <p className="mb-4 text-sm text-muted">
            Every photo opens full size. The arrow keys and swiping go between them, and Escape closes it.
          </p>
          <div className="grid grid-cols-3 gap-2">
            {sampleMedia.map((item, i) => (
              <MediaButton key={item.src} items={sampleMedia} index={i} className="aspect-square w-full rounded-lg" />
            ))}
          </div>
        </Specimen>

        <Specimen title="Message box">
          <div className="grid gap-4">
            <Composer label="Text Alex" note="A reminder, or nothing." onSend={pause} />
            <Composer label="Text Taylor" note="Why nobody can send." disabled onSend={pause} />
          </div>
        </Specimen>

        <Specimen title="Drop-downs">
          <div className="grid gap-4">
            <Select
              label="Pick list"
              name="pick"
              hint="For a few choices."
              options={[
                { value: 'bishop', label: 'Bishop' },
                { value: 'first', label: 'First counselor' },
                { value: 'second', label: 'Second counselor' },
              ]}
            />
            <Select
              label="Pick list with headings"
              name="pick-grouped"
              options={[
                { value: 'tithing', label: 'Tithing declaration', group: 'Invite to book' },
                { value: 'bishop', label: 'Meet with the bishop', group: 'Invite to book' },
                { value: 'activity', label: 'Ward activity', group: 'Ward news' },
                { value: 'own', label: 'Write my own' },
              ]}
            />
            <PickSeveral />
            <Combobox
              label="Searchable list"
              hint="For a long list. Type to filter."
              required
              placeholder="Choose a person"
              groups={[
                {
                  title: 'Bishopric',
                  items: [
                    { value: '1', label: 'Alex Jensen', detail: 'Bishop', icon: UserRound },
                    { value: '2', label: 'Sam Lee', detail: 'First counselor', icon: UserRound },
                  ],
                },
                {
                  title: 'Committees',
                  items: [
                    { value: '3', label: 'Taylor Jones', detail: 'Activities', icon: UserRound },
                    { value: '4', label: 'Jordan Hill', detail: 'Institute', icon: UserRound },
                    { value: '5', label: 'Casey Brown', detail: 'Temple and family history', icon: UserRound },
                  ],
                },
              ]}
            />
            <SuggestField
              label="Text with suggestions"
              name="organization"
              hint="Suggests matches, and still takes anything."
              suggestions={['Activities Committee', 'Bishopric', 'Elders Quorum', 'Institute', 'Relief Society']}
              required
            />
            <div className="flex items-center gap-3">
              <SearchMenu
                label="Sam Lee. Change member"
                className={buttonClass.secondary}
                trigger={
                  <>
                    Sam Lee <ChevronDown aria-hidden className="size-4" />
                  </>
                }
                card={<p>Point at the button to see details like these.</p>}
                empty="Nobody to choose from."
                action={{ label: 'Add member', icon: UserRoundPlus, onSelect: () => {} }}
                groups={[
                  {
                    items: [
                      { value: '1', label: 'Alex Jensen', detail: '(801) 555-0100', icon: UserRound },
                      { value: '2', label: 'Sam Lee', detail: '(801) 555-0101', icon: UserRound },
                    ],
                  },
                ]}
                onChoose={pause}
              />
              <DropdownMenu
                trigger={
                  <>
                    Menu <ChevronDown aria-hidden className="size-4" />
                  </>
                }
                groups={[
                  [
                    { label: 'Calendar', icon: CalendarDays, color: 'text-pine', to: '/calendar' },
                    { label: 'Photos', icon: Image, color: 'text-org-activities', to: '/photos' },
                  ],
                  [{ label: 'Close', icon: X, onSelect: () => {} }],
                ]}
              />
            </div>
          </div>
        </Specimen>

        <Specimen title="Menu and link cards">
          <NavList
            title="Get involved"
            items={[
              // Points here so the sample shows a selected row.
              { to: '/design', label: 'Selected page', icon: House },
              { to: '/activities', label: 'Activities', icon: Sparkles },
              { to: '/hegroups', label: 'Home evening', icon: UsersRound },
            ]}
          />
          <div className="mt-4 grid gap-4">
            <LinkCard to="/sunday" title="Join us Sunday" icon={Church}>
              See the program and how to get there.
            </LinkCard>
            <PanelCard title="Prayer list" icon={HandHeart} detail="Opens a form in a side panel.">
              <Form submitLabel="Add name" onSave={pause}>
                <TextField label="Name" name="name" required />
              </Form>
            </PanelCard>
          </div>
        </Specimen>

        <Specimen title="On and off">
          <Switch label="Publish on the site" defaultChecked />
          <Switch label="Show phone and email" />
          <div className="mt-2 border-t border-edge pt-2">
            <Checkbox label="Show past events" defaultChecked />
            <Checkbox label="Group leader" />
          </div>
        </Specimen>

        <Specimen title="Filters and choices">
          <div className="flex flex-wrap gap-2">
            {['All', 'Bishopric', 'Institute', 'Relief Society'].map((name) => (
              <Button key={name} variant="chip" aria-pressed={filter === name} onClick={() => setFilter(name)}>
                {name}
              </Button>
            ))}
          </div>
          <div className="mt-4 grid gap-2">
            {['4:00 PM', '4:30 PM'].map((name) => (
              <Button key={name} variant="option" aria-pressed={time === name} onClick={() => setTime(name)}>
                <span className="font-semibold">{name}</span> · Bishop
              </Button>
            ))}
          </div>
        </Specimen>

        <Specimen title="Badges">
          <div className="flex flex-wrap gap-2">
            <Badge tone="solid">New</Badge>
            <Badge>Draft</Badge>
            <Badge tone="outline">Private</Badge>
            <Badge dot="bg-pine">Ward Mission</Badge>
            <Badge dot="bg-org-institute">Institute</Badge>
            <Badge dot="bg-org-activities">Activities</Badge>
            <Badge dot="bg-gold">Waiting</Badge>
          </div>
        </Specimen>

        <div className="mb-6 break-inside-avoid">
          <EventCard
            event={{
              id: 0,
              date: day,
              startTime: '19:00:00',
              endTime: '20:00:00',
              title: 'Ward Prayer',
              location: 'Amanda Knight Lobby',
              locationPrivate: false,
              description: 'Everyone is welcome. Bring a friend.',
              organization: 'Ward Mission',
            }}
          />
        </div>

        <div className="mb-6 break-inside-avoid">
          <List>
            <ListItem
              title="Taylor Jones"
              detail="Sunday School teacher · 801-555-0100"
              edit={{
                title: 'Edit Taylor Jones',
                form: (
                  <Form submitLabel="Save" onSave={pause}>
                    <TextField label="Name" name="name" defaultValue="Taylor Jones" required />
                  </Form>
                ),
              }}
              actions={
                <ConfirmButton
                  label="Delete"
                  title="Delete Taylor Jones?"
                  detail="This is a sample, so nothing is deleted."
                  option="Text them about it"
                  onConfirm={pause}
                />
              }
            />
            <ListItem
              title="Sam Lee"
              detail="Sent a survey today"
              actions={
                <ActionButton variant="secondary" onAction={pause}>
                  Add to members
                </ActionButton>
              }
            />
          </List>
        </div>

        <Specimen title="Messages">
          <div className="grid gap-3">
            <Notice tone="success">Your RSVP was saved.</Notice>
            <Notice tone="error">That time is no longer available.</Notice>
            <Notice>The program goes up on Friday.</Notice>
            <EmptyState>No rides are posted yet.</EmptyState>
          </div>
        </Specimen>

        <Specimen title="Skeletons">
          <p className="mb-4 text-sm text-muted">
            For data that is loading. Titles, labels and anything else that won’t change stay as they are.
          </p>
          <div className="grid gap-4">
            <p>
              Sacrament meeting is at <Skeleton className="w-16" />
            </p>
            <div className="flex gap-4">
              <SkeletonBox className="size-20 shrink-0 rounded-xl" />
              <p className="min-w-0 flex-1">
                <SkeletonText lines={3} />
              </p>
            </div>
            <SkeletonList rows={2} />
            <EventCardSkeleton />
          </div>
        </Specimen>

        <Specimen title="Spinner">
          <p className="text-sm text-muted">Only when there’s no shape to show yet, like a page still downloading.</p>
          <Spinner className="min-h-32" />
        </Specimen>

        <Specimen title="Fade-in">
          <FadeIn />
        </Specimen>

        <Specimen title="Colors">
          <ul className="grid grid-cols-3 gap-3 text-sm">
            {colors.map(({ name, use, className }) => (
              <li key={name}>
                <span className={`block h-12 rounded-xl border border-edge ${className}`} />
                <span className="mt-1 block font-semibold">{name}</span>
                <span className="block text-xs text-muted">{use}</span>
              </li>
            ))}
          </ul>
        </Specimen>
      </div>

    </Page>
  )
}
