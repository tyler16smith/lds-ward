import {
  CalendarCheck,
  Car,
  Check,
  Church,
  Code,
  House,
  Images,
  Lock,
  Megaphone,
  MessageSquare,
  ScrollText,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import FanOut from '../components/landing/FanOut'
import Globe from '../components/landing/Globe'
import RetypedText from '../components/landing/RetypedText'
import { ArrowLink, ButtonLink, LinkCard, Load, Skeleton, SkeletonBox } from '../components/ui'
import { cardClass } from '../components/ui/styles'
import { CODE_URL, SITE_NAME, usePageTitle } from '../lib/site'
import { useApi } from '../lib/useApi'

type Point = { icon: LucideIcon; title: string; body: string }

function Bubble({ by, children }: { by: string; children: ReactNode }) {
  return (
    <div className="ml-auto grid max-w-[85%] justify-items-end gap-1">
      <p className="px-1 text-sm text-muted">{by}</p>
      <p className="rounded-card rounded-br-sm bg-send px-4 py-2.5 text-white">{children}</p>
    </div>
  )
}

// Only what works today. Leaders can't connect Google until the site has its keys. The pictures are made up.
const benefits: { title: string; body: string; points: string[]; note?: string; picture: ReactNode }[] = [
  {
    title: 'Permissioned texting for the whole ward',
    body: 'Each presidency texts its own people from the ward’s number, not their own phones. The conversations stay with the ward when callings change.',
    points: [
      'The Elders Quorum texts its members, and the Relief Society texts theirs',
      'Presidencies see only their own conversations',
      'The bishopric and secretaries see every conversation in the ward',
    ],
    note: 'Booking works today. Texting turns on once your ward’s number is registered.',
    picture: [
      { who: 'Bishopric', to: 'Whole ward', text: 'Hi Emma, please pick a time for tithing settlement.' },
      { who: 'Elders Quorum', to: 'Elders Quorum only', text: 'Hi Luis, please pick a time for a ministering interview.' },
      { who: 'Relief Society', to: 'Relief Society only', text: 'Hi Sarah, our soup night is Thursday at 6:30. Come hungry!' },
    ].map(({ who, to, text }) => (
      <div key={who} className="rounded-card bg-subtle px-5 py-4">
        <p className="flex flex-wrap items-baseline justify-between gap-x-4">
          <span className="font-semibold">{who}</span>
          <span className="text-sm text-muted">{to}</span>
        </p>
        <p className="mt-1">{text}</p>
      </div>
    )),
  },
  {
    title: 'Outreach that runs itself',
    body: 'People pick from the times you’re free, the way they would with Calendly. Confirmations and reminders go out on their own.',
    points: ['Each leader sets weekly hours and days off', 'Members can move or cancel without calling anyone'],
    picture: (
      <>
        <Bubble by="Automatic">
          You’re set with the bishop, Sun, Jan 10 at 1:30 PM.
        </Bubble>
        <Bubble by="The day before">
          Reminder: your appointment with the bishop is Sun, Jan 10 at 1:30 PM.
        </Bubble>
        <Bubble by="The hour before">
          Reminder: your appointment with the bishop is at 1:30 PM.
        </Bubble>
      </>
    ),
  },
  {
    title: 'Ward events on everyone’s own calendar',
    body: 'Add an event once. Anyone who follows the ward calendar sees it in Google Calendar, Apple Calendar or Outlook.',
    points: ['When a time or place changes, their calendar catches up', 'Members follow it once and don’t need an account'],
    picture: [
      { day: 'Sun', date: 10, title: 'Sacrament meeting', when: '9:00 AM' },
      { day: 'Mon', date: 11, title: 'Home evening', when: '7:00 PM' },
      { day: 'Fri', date: 15, title: 'Ward dinner', when: '6:30 PM' },
    ].map(({ day, date, title, when }) => (
      <div key={title} className="flex items-center gap-4 rounded-card bg-subtle px-4 py-3">
        <p className="w-10 text-center">
          <span className="block text-sm text-muted">{day}</span>
          <span className="block font-display text-2xl leading-none">{date}</span>
        </p>
        <p>
          <span className="block font-semibold">{title}</span>
          <span className="block text-sm text-muted">{when}</span>
        </p>
      </div>
    )),
  },
]

const extras: Point[] = [
  { icon: ScrollText, title: 'Sunday programs', body: 'The hymns, speakers and prayers for the week.' },
  { icon: Megaphone, title: 'Announcements', body: 'One place to look instead of another group chat.' },
  { icon: CalendarCheck, title: 'RSVPs', body: 'Know who’s coming before you buy the food.' },
  { icon: Car, title: 'Rides', body: 'People offer seats, and others take them.' },
  { icon: House, title: 'Home evening groups', body: 'Everyone can find their group.' },
  { icon: Images, title: 'Photos', body: 'Members send them in, and a leader approves them.' },
]

const steps = [
  { title: 'Name your ward', body: 'Tell us where and when you meet, and make your sign-in.' },
  { title: 'Add leaders and their hours', body: 'People can book as soon as one leader has hours.' },
  { title: 'Share your links', body: 'Send out the booking link and the ward calendar.' },
]

const promises: Point[] = [
  { icon: Lock, title: 'Notes to the bishop stay with the bishopric', body: 'Secretaries can see that there’s a note, but not what it says.' },
  { icon: MessageSquare, title: 'Booking links don’t give much away', body: 'A link shows a first name and the kind of appointment, and nothing else about the person.' },
  { icon: ShieldCheck, title: 'Nobody is texted without agreeing', body: 'Anyone can reply STOP, and the texts stop.' },
  { icon: Code, title: 'It’s open source', body: 'Anyone can read the code and see how your ward’s information is handled.' },
]

const questions: { q: string; a: string; link?: { href: string; label: string } }[] = [
  { q: 'When can we start texting?', a: 'Once a phone number is registered for your ward. Booking links, the calendar and everything else work as soon as you sign up.' },
  { q: 'Can it replace Calendly?', a: 'For ward appointments, yes. Leaders set their hours, and members pick from the times that are open.' },
  { q: 'Who can set up a ward?', a: 'Anyone who helps lead it, once the bishop knows and agrees.' },
  { q: 'Do members need an account?', a: 'No. They open the link and choose a time. Only leaders sign in.' },
  { q: 'Is this run by the Church?', a: 'No. It’s independent, and it isn’t endorsed by The Church of Jesus Christ of Latter-day Saints. Your records stay in the Church’s own systems.' },
  { q: 'Does it work outside Utah?', a: 'Every time is in Mountain Time, so for now it fits best for wards that use it.' },
  {
    q: 'Is it open source?',
    a: 'Yes. The code is free to read, use and change under the MIT license.',
    link: { href: CODE_URL, label: 'See the code on GitHub' },
  },
]

/** The page's main button, and when texting starts. Keep them together, because the page is mostly about texting. */
function SetUp() {
  return (
    <div className="grid justify-items-center gap-3">
      <div className="flex flex-wrap justify-center gap-3">
        <ButtonLink to="/start">Set up your ward</ButtonLink>
        <ButtonLink variant="secondary" href="/demo" className="dark:bg-surface">
          Try the demo
        </ButtonLink>
      </div>
      <p className="max-w-sm text-sm text-balance text-muted">Booking works today. Texting turns on once your ward’s number is registered.</p>
    </div>
  )
}

/** Keep this the same shape as the wards under "Find your ward". */
function WardsSkeleton() {
  return (
    <div className={`flex gap-4 ${cardClass} dark:bg-surface`}>
      <SkeletonBox className="mt-1 size-5 shrink-0 rounded-full" />
      <div>
        <p className="font-display text-xl">
          <Skeleton className="w-52" />
        </p>
        <p className="mt-1 text-sm text-muted">
          <Skeleton className="w-60" />
        </p>
      </div>
    </div>
  )
}

/** The front page: what this does for a ward, a way to set one up, and links to the wards that use it. */
export default function LandingPage() {
  usePageTitle('Texting your ward, made simple')
  const request = useApi('GET /api/wards')
  const { hash } = useLocation()

  // The browser looks for the section before the page is drawn, so go there now.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [hash])

  return (
    <div data-dark-mode>
      <Globe />
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-4 lg:px-8">
        <p className="font-display text-xl tracking-tight">{SITE_NAME}</p>
        <nav aria-label="Main" className="-mr-3 flex">
          <ButtonLink variant="ghost" href="/demo" className="max-sm:hidden">
            Try the demo
          </ButtonLink>
          <ButtonLink variant="ghost" to="#wards">
            Find your ward
          </ButtonLink>
          <ButtonLink variant="ghost" to="/start">
            Get started
          </ButtonLink>
        </nav>
      </header>

      <main>
        {/* The middle of the screen, less the header and half of what's here. It's padding on top only, so the lines start right under the message. */}
        <section className="mx-auto grid max-w-5xl content-start justify-items-center gap-10 px-4 pt-[max(2rem,calc(50svh-17.25rem))] pb-4 text-center motion-reduce:min-h-[calc(100svh-4.75rem)] md:gap-14 md:pt-[max(2rem,calc(50svh-15.5rem))] lg:pt-[max(2rem,calc(50svh-13.25rem))]">
          <h1 className="text-5xl tracking-tight text-balance md:text-7xl">Texting your ward, made simple</h1>
          <RetypedText />
        </section>

        <FanOut>
          <h2 className="text-3xl text-balance md:text-4xl">One message out. Everyone books in one place.</h2>
          <p className="mt-2 text-muted">Each person gets their own link, with their name already filled in.</p>
          <ButtonLink href="/demo" className="mt-5">
            Try the demo
          </ButtonLink>
        </FanOut>

        <section className="border-y border-edge bg-white dark:bg-surface">
          <div className="mx-auto grid max-w-6xl gap-20 px-4 py-20 lg:gap-28 lg:px-8 lg:py-28">
            {benefits.map(({ title, body, points, note, picture }) => (
              <div key={title} className="grid items-center gap-8 lg:grid-cols-2 lg:gap-20">
                <div>
                  <h2 className="text-3xl text-balance md:text-4xl">{title}</h2>
                  <p className="mt-4 max-w-prose text-lg text-muted">{body}</p>
                  <ul className="mt-6 grid gap-3">
                    {points.map((point) => (
                      <li key={point} className="flex gap-3">
                        <Check aria-hidden className="mt-1 size-4 shrink-0 text-pine" />
                        {point}
                      </li>
                    ))}
                  </ul>
                  {note && <p className="mt-6 text-sm text-muted">{note}</p>}
                </div>
                <div aria-hidden className="grid gap-4 rounded-3xl border border-edge p-5 select-none md:p-8">
                  {picture}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-24">
          <h2 className="text-3xl text-balance md:text-4xl">And the rest of the ward’s week</h2>
          <ul className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {extras.map(({ icon: Icon, title, body }) => (
              <li key={title}>
                <Icon aria-hidden strokeWidth={1.75} className="size-6 text-pine" />
                <h3 className="mt-3 text-xl">{title}</h3>
                <p className="mt-1 text-muted">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-navy text-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 lg:grid-cols-[2fr_3fr] lg:gap-16 lg:px-8 lg:py-20">
            <div>
              <h2 className="text-3xl text-balance md:text-4xl">Private things stay private</h2>
              <p className="mt-3 text-white/80">Each ward’s information is its own. Another ward’s leaders can’t sign in to yours. Tyler, who runs the site, can open any ward’s portal to help.</p>
            </div>
            <ul className="grid gap-6">
              {promises.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex gap-4">
                  <Icon aria-hidden strokeWidth={1.75} className="mt-1 size-5 shrink-0 text-gold" />
                  <div>
                    <h3 className="text-xl">{title}</h3>
                    <p className="mt-0.5 text-white/80">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-20">
          <h2 className="text-3xl md:text-4xl">Set it up yourself in a few minutes</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3">
            {steps.map(({ title, body }, i) => (
              <li key={title}>
                <span aria-hidden className="font-display text-4xl text-gold-deep">
                  {i + 1}
                </span>
                <h3 className="mt-2 text-xl">{title}</h3>
                <p className="mt-1 text-muted">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="wards" className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-20">
          <h2 className="text-3xl md:text-4xl">Find your ward</h2>
          <p className="mt-2 text-muted">Don’t see yours? Ask a ward leader for the link.</p>
          <div className="mt-6 grid gap-4 md:grid-cols-2 dark:[&_a]:bg-surface">
            <Load request={request} skeleton={<WardsSkeleton />}>
              {(wards) =>
                wards.map((ward) => (
                  <LinkCard key={ward.slug} reloadDocument to={`/${ward.slug}`} title={ward.name} icon={Church}>
                    {ward.stake} · {ward.city}
                  </LinkCard>
                ))
              }
            </Load>
          </div>
        </section>

        <section className="border-t border-edge bg-white dark:bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16 lg:px-8 lg:py-20">
            <h2 className="text-3xl md:text-4xl">Good to know</h2>
            <dl className="mt-8 grid gap-x-16 gap-y-8 md:grid-cols-2">
              {questions.map(({ q, a, link }) => (
                <div key={q}>
                  <dt className="font-semibold">{q}</dt>
                  <dd className="mt-1 text-muted">
                    <p>{a}</p>
                    {link && (
                      <ArrowLink href={link.href} className="-ml-3">
                        {link.label}
                      </ArrowLink>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-16 grid justify-items-center gap-6 border-t border-edge pt-16 text-center">
              <h2 className="text-3xl text-balance md:text-5xl">Ready to set up your ward?</h2>
              <SetUp />
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
