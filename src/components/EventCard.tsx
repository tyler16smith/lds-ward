import { CalendarPlus } from 'lucide-react'
import { eventIcsUrl, formatSpan, mapsUrl, relativeLabel, type WardEvent } from '../lib/dates'
import { orgColor } from '../lib/orgColor'
import { ArrowLink, Badge, ButtonLink, Card, Skeleton, SkeletonBox } from './ui'

/** Keep this the same shape as EventCard. */
export function EventCardSkeleton({ featured = false }: { featured?: boolean }) {
  return (
    <Card>
      <p className="text-sm text-pine">
        <Skeleton className="w-52" />
      </p>
      <p className={`mt-2 font-display ${featured ? 'text-3xl' : 'text-xl'}`}>
        <Skeleton className="w-56" />
      </p>
      <p className="mt-1 flex min-h-11 items-center text-sm md:min-h-9">
        <Skeleton className="w-44" />
      </p>
      <p className="mt-1 text-sm text-muted">
        <Skeleton className="w-72" />
      </p>
      <SkeletonBox className="mt-4 h-11 w-40 rounded-control md:h-10" />
    </Card>
  )
}

export default function EventCard({ event, featured = false }: { event: WardEvent; featured?: boolean }) {
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-pine">
        <span>
          {relativeLabel(event.date)} · {formatSpan(event.startTime, event.endTime)}
        </span>
        {event.organization && <Badge dot={orgColor(event.organization)}>{event.organization}</Badge>}
      </div>
      <h3 className={`mt-2 ${featured ? 'text-3xl' : 'text-xl'}`}>{event.title}</h3>
      {event.location && (
        <div className="mt-1 -ml-3">
          <ArrowLink href={mapsUrl(event.location)}>{event.location}</ArrowLink>
        </div>
      )}
      {event.locationPrivate && !event.location && (
        <p className="mt-2 text-sm text-muted">At a member’s home. Ask a ward leader for the address.</p>
      )}
      {event.description && <p className="mt-1 text-sm whitespace-pre-line text-muted">{event.description}</p>}
      <ButtonLink
        variant="secondary"
        className="mt-4 text-sm"
        href={eventIcsUrl(event)}
        download={`${event.title.replace(/[^\w -]/g, '')}.ics`}
      >
        <CalendarPlus aria-hidden className="size-4 shrink-0" />
        Add to calendar
      </ButtonLink>
    </Card>
  )
}
