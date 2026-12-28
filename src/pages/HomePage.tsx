import { Church, ClipboardList } from 'lucide-react'
import { useEffect, useState, type ComponentProps } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import EventCard, { EventCardSkeleton } from '../components/EventCard'
import { ArrowLink, Badge, Card, EmptyState, LinkCard, List, Load, LoadError, Skeleton } from '../components/ui'
import { upcomingEvents } from '../lib/dates'
import { usePageTitle } from '../lib/site'
import { useApi } from '../lib/useApi'

/** Hides itself if the file is missing: the photos aren't in the public repo (see README). */
function Photo({ alt, ...props }: ComponentProps<'img'> & { alt: string }) {
  const [missing, setMissing] = useState(false)
  return missing ? null : <img alt={alt} {...props} onError={() => setMissing(true)} />
}

/** The temple in public/temple.webp. */
const TEMPLE_PHOTO = 'Provo City Center Temple'

// The first one says which temple is near the ward.
const resources = [
  { title: 'Temple Appointments', body: null, href: 'https://tos.churchofjesuschrist.org/?lang=eng', cta: 'Book a temple time' },
  { title: 'Come Follow Me', body: 'This week’s scripture study and lesson materials', href: 'https://www.churchofjesuschrist.org/study/come-follow-me', cta: 'Study this week’s lesson' },
  { title: 'Ward Directory', body: 'Find contact info for ward members on the Church’s website', href: 'https://directory.churchofjesuschrist.org/', cta: 'View directory' },
  { title: 'BYU Religious Education', body: 'Register for religion classes and evening institute', href: 'https://religion.byu.edu/', cta: 'See religion classes' },
  { title: 'Ministering', body: 'Find your assigned ministering brothers and sisters', href: 'https://lcr.churchofjesuschrist.org/', cta: 'Sign in to LCR' },
  { title: 'Gospel Library', body: 'Scriptures, General Conference talks, and devotionals', href: 'https://www.churchofjesuschrist.org/study', cta: 'Open library' },
]

// Sections that moved to their own pages. Old links to them still work.
const moved: Record<string, string> = { '#leaders': '/callings', '#meetings': '/sunday' }

/** Keep this the same shape as the events under "Coming up". */
function EventsSkeleton() {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <EventCardSkeleton featured />
      <div className="grid gap-4">
        <EventCardSkeleton />
        <EventCardSkeleton />
        <EventCardSkeleton />
      </div>
    </div>
  )
}

function AnnouncementsSkeleton() {
  return (
    <List>
      {['w-3/4', 'w-1/2', 'w-2/3'].map((width) => (
        <li key={width} className="p-4 md:px-6">
          <Skeleton className={width} />
        </li>
      ))}
    </List>
  )
}

export default function HomePage() {
  usePageTitle()
  const request = useApi('GET /api/home')
  const site = request.data?.settings
  const loaded = !!request.data
  const { hash, key } = useLocation()

  // Things move as the data arrives, so go to the section again once it has.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [hash, key, loaded])

  if (moved[hash]) return <Navigate to={moved[hash]} replace />
  if (request.error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <LoadError request={request} />
      </main>
    )
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-12 px-4 py-4 lg:px-8 lg:py-8">
      <section className="grid overflow-hidden rounded-card bg-navy text-white lg:grid-cols-[3fr_2fr]">
        <Photo
          src="/byu-sign.webp"
          alt="The Brigham Young University sign beside trees and flowers"
          className="block aspect-[612/336] min-h-full w-full object-cover object-top"
        />
        <div className="self-center p-6 md:p-8">
          <p className="text-gold">{site?.stakeName ?? <Skeleton className="w-36" />} · {site?.city ?? <Skeleton className="w-24" />}</p>
          <h1 className="mt-1 text-3xl md:text-4xl">{site?.wardName ?? <Skeleton className="w-64" />}</h1>
          <p className="mt-2 text-lg text-white/80">{site?.tagline ?? <Skeleton className="w-52" />}</p>
        </div>
      </section>

      {request.data?.announcements.length !== 0 && (
        <section id="announcements">
          <h2 className="mb-4 text-2xl">Announcements</h2>
          <Load request={request} skeleton={<AnnouncementsSkeleton />}>
            {({ announcements }) => (
              <List>
                {announcements.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 p-4 md:px-6">
                    {item.isNew && <Badge tone="solid">New</Badge>}
                    <span className="min-w-0 whitespace-pre-line">{item.body}</span>
                  </li>
                ))}
              </List>
            )}
          </Load>
        </section>
      )}

      <section id="calendar">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-2xl">Coming up</h2>
          <ArrowLink to="/calendar" className="-my-1 -mr-3">
            Full calendar
          </ArrowLink>
        </div>
        <Load request={request} skeleton={<EventsSkeleton />}>
          {({ events }) => {
            const [next, ...rest] = upcomingEvents(events)
            return next ? (
              <div className="grid items-start gap-4 xl:grid-cols-2">
                <EventCard event={next} featured />
                <div className="grid gap-4">
                  {rest.slice(0, 3).map((event) => (
                    <EventCard key={event.id} event={event} />
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState>No upcoming activities are on the calendar right now.</EmptyState>
            )
          }}
        </Load>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <LinkCard to="/sunday" title="Join us Sunday" icon={Church}>
          Sacrament meeting is at {site ? `${site.sacramentTime}.` : <Skeleton className="w-16" />} See the program and how to get there.
        </LinkCard>
        <LinkCard to="/survey" title="Take the ward survey" icon={ClipboardList}>
          Help the bishopric get to know you.
        </LinkCard>
      </div>

      <section id="resources">
        <h2 className="mb-4 text-2xl">Church and BYU links</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {resources.map((item) => (
            <Card key={item.title}>
              <h3 className="text-xl">{item.title}</h3>
              <p className="mt-2 text-sm text-muted">{item.body ?? (site ? `Schedule ordinances at ${site.temple ? `the ${site.temple}` : 'a temple near you'}` : <Skeleton className="w-56" />)}</p>
              <ArrowLink className="mt-2 -ml-3" href={item.href}>
                {item.cta}
              </ArrowLink>
            </Card>
          ))}
        </div>
      </section>

      {site?.temple === TEMPLE_PHOTO && (
        <Photo
          src="/temple.webp"
          alt="Provo City Center Temple at sunset, behind tulips and a statue of a family"
          width={1080}
          height={724}
          loading="lazy"
          className="block aspect-[1080/543] h-auto w-full rounded-card object-cover"
        />
      )}
    </main>
  )
}
