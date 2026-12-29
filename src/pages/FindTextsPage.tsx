import { MessageSquare } from 'lucide-react'
import { EmptyState, LinkCard, Load, Page, SkeletonBox } from '../components/ui'
import { useApi } from '../lib/useApi'

/** Where our texts send someone when we don't know their ward, to sign up or change what they get. */
export default function FindTextsPage() {
  const request = useApi('GET /api/wards')
  return (
    <Page title="Which ward?" intro="Choose your ward to sign up for its texts, or to change what you get." back={{ to: '/', label: 'Home' }}>
      <div className="grid gap-4">
        <Load request={request} skeleton={<SkeletonBox className="h-24 w-full rounded-card" />}>
          {(wards) =>
            wards.length === 0 ? (
              <EmptyState>No wards are listed yet.</EmptyState>
            ) : (
              <div className="grid gap-4">
                {wards.map((ward) => (
                  <LinkCard key={ward.slug} reloadDocument to={`/${ward.slug}/texts`} title={ward.name} icon={MessageSquare}>
                    {ward.stake}, {ward.city}
                  </LinkCard>
                ))}
              </div>
            )
          }
        </Load>
        <p className="text-sm text-muted">Not here? Open your ward’s own site and add /texts to its address, or ask a ward leader for the link.</p>
      </div>
    </Page>
  )
}
