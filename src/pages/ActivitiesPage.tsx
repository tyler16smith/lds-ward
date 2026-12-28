import { Car, ClipboardList, Heart, Image } from 'lucide-react'
import { LinkCard, Page } from '../components/ui'
import { useApi } from '../lib/useApi'

export default function ActivitiesPage() {
  // Only a hint on the card. The RSVP page shows its own errors.
  const open = useApi('GET /api/rsvp').data?.length
  return (
    <Page title="Activities" intro="Join in, or plan something yourself.">
      <div className="grid gap-4 sm:grid-cols-2">
        <LinkCard to="/rsvp" title="RSVP" icon={ClipboardList}>
          {open ? `${open} open right now.` : 'Tell us you’re coming to a ward event.'}
        </LinkCard>
        <LinkCard to="/datenight" title="Date nights" icon={Heart}>
          Join a group date, or plan one.
        </LinkCard>
        <LinkCard to="/rideshare" title="Rides" icon={Car}>
          Find a ride, offer one, or ask for one.
        </LinkCard>
        <LinkCard to="/photos" title="Photos" icon={Image}>
          See pictures from ward activities and share yours.
        </LinkCard>
      </div>
    </Page>
  )
}
