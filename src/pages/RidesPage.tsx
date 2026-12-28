import JoinPost from '../components/JoinPost'
import ManageNotice from '../components/ManageNotice'
import { Button, Card, EmptyState, Form, Load, Page, PanelButton, Skeleton, TextArea, TextField } from '../components/ui'
import { Select } from '../components/ui/dropdowns'
import { api } from '../lib/api'
import { read } from '../lib/forms'
import { useApi } from '../lib/useApi'
import { useManageLink } from '../lib/useManageLink'

function RidesSkeleton() {
  return (
    <div className="grid gap-4">
      {[1, 2].map((post) => (
        <Card key={post}>
          <p className="text-sm text-pine">
            <Skeleton className="w-28" />
          </p>
          <p className="mt-1 font-display text-2xl">
            <Skeleton className="w-52" />
          </p>
          <p className="mt-1">
            <Skeleton className="w-64" />
          </p>
          <p className="mt-2 text-sm text-muted">
            <Skeleton className="w-36" />
          </p>
          <div className="mt-3">
            <Button variant="secondary" disabled>
              <Skeleton className="w-20" />
            </Button>
          </div>
        </Card>
      ))}
    </div>
  )
}

function PostRide({ onDone }: { onDone: (post: { id: number; manageToken: string }) => void }) {
  return (
    <Form
      submitLabel="Post ride"
      onSave={async (form) => {
        const { text, number, choice } = read(form)
        const post = await api('POST /api/rides', {
          body: {
            kind: choice<'offer' | 'need'>('kind'),
            name: text('name'),
            destination: text('destination'),
            whenText: text('whenText'),
            seats: number('seats'),
            notes: text('notes'),
          },
        })
        onDone(post)
      }}
    >
      <p className="text-muted">This page is public, so don’t post a home address.</p>
      <Select
        label="I am"
        name="kind"
        options={[
          { value: 'offer', label: 'Driving' },
          { value: 'need', label: 'Looking for a ride' },
        ]}
      />
      <TextField label="Your name" name="name" autoComplete="name" required />
      <TextField label="Destination" name="destination" required />
      <TextField label="When" name="whenText" placeholder="Friday at 5 PM" required />
      <TextField label="Open seats" name="seats" type="number" min={1} max={100} hint="Only if you’re driving." />
      <TextArea label="Notes" name="notes" />
    </Form>
  )
}

export default function RidesPage() {
  const request = useApi('GET /api/rides')
  const { managed, manage, stop } = useManageLink()
  const mine = managed && request.data?.find((ride) => ride.id === managed.id)

  return (
    <Page
      title="Rides"
      intro="Find a ride, offer one, or ask for one."
      back={{ to: '/activities', label: 'Activities' }}
      action={
        <PanelButton label="Post a ride">
          <PostRide
            onDone={(post) => {
              request.reload()
              manage(post)
            }}
          />
        </PanelButton>
      }
    >
      {managed && mine && (
        <ManageNotice
          name={mine.destination}
          onRemove={async () => {
            await api('DELETE /api/rides/:id', { id: managed.id, query: { token: managed.token } })
            stop()
            request.reload()
          }}
        />
      )}
      <Load request={request} skeleton={<RidesSkeleton />}>
        {(rides) => (
          <div className="grid gap-4">
            {rides.length === 0 && <EmptyState>No rides are posted yet. Post the first one.</EmptyState>}
            {rides.map((ride) => {
              const offer = ride.kind === 'offer'
              const full = offer && ride.seats ? ride.joined >= ride.seats : false
              return (
                <Card key={ride.id}>
                  <p className="text-sm font-semibold text-pine">{offer ? 'Offering a ride' : 'Needs a ride'}</p>
                  <h2 className="mt-1 text-2xl">{ride.destination}</h2>
                  <p className="mt-1">
                    {ride.name} · {ride.whenText}
                  </p>
                  {ride.notes && <p className="mt-1 text-sm whitespace-pre-line text-muted">{ride.notes}</p>}
                  <p className="mt-2 text-sm text-muted">
                    {offer
                      ? ride.seats
                        ? `${ride.joined} of ${ride.seats} seats taken`
                        : `${ride.joined} signed up`
                      : ride.joined
                        ? `${ride.joined} offered to drive`
                        : 'No driver yet'}
                  </p>
                  <div className="mt-3">
                    <JoinPost
                      label={offer ? 'Take a seat' : 'Offer to drive'}
                      title={`Ride to ${ride.destination}`}
                      full={full}
                      onJoin={async (form) => {
                        await api('POST /api/rides/:id/join', { id: ride.id, body: { name: read(form).text('name') } })
                        request.reload()
                      }}
                    />
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </Load>
    </Page>
  )
}
