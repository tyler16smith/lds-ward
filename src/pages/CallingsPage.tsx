import { Mail, MessageSquare, Phone } from 'lucide-react'
import { ButtonLink, Card, EmptyState, List, ListItem, Load, Page, Skeleton, SkeletonList } from '../components/ui'
import type { Response } from '../lib/api'
import { useApi } from '../lib/useApi'

type Leader = Response<'GET /api/leaders'>[number]

function Contact({ leader: { name, phone, email } }: { leader: Leader }) {
  return (
    <div className="-mx-3 flex flex-wrap">
      {phone && (
        <ButtonLink variant="ghost" href={`sms:${phone}`} aria-label={`Text ${name}`}>
          <MessageSquare aria-hidden className="size-4 shrink-0" />
          Text
        </ButtonLink>
      )}
      {phone && (
        <ButtonLink variant="ghost" href={`tel:${phone}`} aria-label={`Call ${name}`}>
          <Phone aria-hidden className="size-4 shrink-0" />
          Call
        </ButtonLink>
      )}
      {email && (
        <ButtonLink variant="ghost" href={`mailto:${email}`} aria-label={`Email ${name}`}>
          <Mail aria-hidden className="size-4 shrink-0" />
          Email
        </ButtonLink>
      )}
    </div>
  )
}

function LeadersSkeleton() {
  return (
    <div className="grid gap-8">
      <div className="grid gap-4 sm:grid-cols-2">
        {[1, 2, 3, 4, 5].map((leader) => (
          <Card key={leader}>
            <p className="font-display text-xl">
              <Skeleton className="w-40" />
            </p>
            <p className="text-sm text-pine">
              <Skeleton className="w-28" />
            </p>
            <p className="mt-2 flex min-h-11 items-center text-sm md:min-h-9">
              <Skeleton className="w-48" />
            </p>
          </Card>
        ))}
      </div>
      <SkeletonList rows={6} actions={null} />
    </div>
  )
}

export default function CallingsPage() {
  const request = useApi('GET /api/leaders')
  return (
    <Page title="Ward leaders" intro="Reach out anytime.">
      <Load request={request} skeleton={<LeadersSkeleton />}>
        {(leaders) => {
          if (leaders.length === 0) return <EmptyState>No callings have been posted yet.</EmptyState>
          const featured = leaders.filter((l) => l.featured && l.name !== 'TBD')
          const others = leaders.filter((l) => !featured.includes(l))
          return (
            <div className="grid gap-8">
              {featured.length > 0 && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {featured.map((leader) => (
                    <Card key={leader.id}>
                      <h2 className="text-xl">{leader.name}</h2>
                      <p className="text-sm text-pine">{leader.calling}</p>
                      {leader.bio && <p className="mt-2 text-sm whitespace-pre-line text-muted">{leader.bio}</p>}
                      <div className="mt-2">
                        <Contact leader={leader} />
                      </div>
                    </Card>
                  ))}
                </div>
              )}
              {others.length > 0 && (
                <List>
                  {others.map((leader) => (
                    <ListItem
                      key={leader.id}
                      title={leader.name}
                      detail={leader.calling}
                      actions={<Contact leader={leader} />}
                    />
                  ))}
                </List>
              )}
            </div>
          )
        }}
      </Load>
    </Page>
  )
}
