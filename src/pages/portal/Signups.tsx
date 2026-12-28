import {
  ActionButton,
  ConfirmButton,
  EmptyState,
  Form,
  List,
  ListItem,
  Load,
  LoadError,
  Skeleton,
  SkeletonList,
  TextArea,
  TextField,
} from '../../components/ui'
import { api } from '../../lib/api'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

const names = (people: { name: string }[]) => people.map((p) => p.name).join(', ')

export default function Signups() {
  const request = useApi('GET /api/portal/signups')
  const { reload } = request
  return (
    <Section
      title="Signups"
      add={{
        label: 'Open an RSVP',
        form: (
          <Form
            submitLabel="Open RSVP"
            onSave={async (form) => {
              const { text } = read(form)
              await api('POST /api/portal/rsvp', { body: { title: text('title'), details: text('details'), open: true } })
              reload()
            }}
          >
            <TextField label="Event" name="title" required />
            <TextArea label="Details" name="details" hint="Everyone who opens the RSVP page can read this." />
          </Form>
        ),
      }}
    >
      {request.error ? (
        <LoadError request={request} />
      ) : (
        <>
          <div>
            <h2 className="mb-2 text-xl">RSVPs</h2>
            <Load request={request} skeleton={<SkeletonList rows={2} actions={<Skeleton className="w-32" />} />}>
              {({ rsvps }) => (
                <>
                  {rsvps.length === 0 && <EmptyState>No RSVPs yet.</EmptyState>}
                  {rsvps.length > 0 && (
                    <List>
                      {rsvps.map((event) => {
                        const coming = event.responses.filter((r) => r.attending)
                        const notComing = event.responses.filter((r) => !r.attending)
                        const total = coming.reduce((sum, r) => sum + 1 + r.guests, 0)
                        return (
                          <ListItem
                            key={event.id}
                            title={event.title}
                            detail={`${event.open ? 'Open' : 'Closed'} · ${total} coming, including guests`}
                            actions={
                              <>
                                <ActionButton
                                  onAction={async () => {
                                    await api('PUT /api/portal/rsvp/:id', { id: event.id, body: { open: !event.open } })
                                    reload()
                                  }}
                                >
                                  {event.open ? 'Close RSVP' : 'Reopen RSVP'}
                                </ActionButton>
                                <ConfirmButton
                                  label="Delete"
                                  title={`Delete the RSVP for “${event.title}”?`}
                                  detail={`This also deletes its ${event.responses.length} responses.`}
                                  onConfirm={async () => {
                                    await api('DELETE /api/portal/rsvp/:id', { id: event.id })
                                    reload()
                                  }}
                                />
                              </>
                            }
                          >
                            {coming.length > 0 && (
                              <p className="mt-2 text-sm">
                                Coming: {coming.map((r) => (r.guests ? `${r.name} +${r.guests}` : r.name)).join(', ')}
                              </p>
                            )}
                            {notComing.length > 0 && <p className="mt-1 text-sm">Not coming: {names(notComing)}</p>}
                          </ListItem>
                        )
                      })}
                    </List>
                  )}
                </>
              )}
            </Load>
          </div>

          <div>
            <h2 className="mb-2 text-xl">Musical numbers</h2>
            <Load request={request} skeleton={<SkeletonList rows={2} actions={<Skeleton className="w-12" />} />}>
              {({ musical }) => (
                <>
                  {musical.length === 0 && <EmptyState>Nobody has signed up.</EmptyState>}
                  {musical.length > 0 && (
                    <List>
                      {musical.map((signup) => (
                        <ListItem
                          key={signup.id}
                          title={`${signup.name}: ${signup.piece}`}
                          detail={[signup.preferredDate, signup.notes].filter(Boolean).join(' · ')}
                          actions={
                            <ConfirmButton
                              label="Delete"
                              title={`Delete ${signup.name}’s signup?`}
                              onConfirm={async () => {
                                await api('DELETE /api/portal/musical/:id', { id: signup.id })
                                reload()
                              }}
                            />
                          }
                        />
                      ))}
                    </List>
                  )}
                </>
              )}
            </Load>
          </div>

          <div>
            <h2 className="mb-2 text-xl">Date nights</h2>
            <Load request={request} skeleton={<SkeletonList rows={2} actions={<Skeleton className="w-12" />} />}>
              {({ dateNights }) => (
                <>
                  {dateNights.length === 0 && <EmptyState>No date nights are posted.</EmptyState>}
                  {dateNights.length > 0 && (
                    <List>
                      {dateNights.map((night) => (
                        <ListItem
                          key={night.id}
                          title={night.activity}
                          detail={`Hosted by ${night.host} · ${night.meetAt}`}
                          actions={
                            <ConfirmButton
                              label="Delete"
                              title={`Delete “${night.activity}”?`}
                              detail={`${night.signups.length} people have joined. The site doesn’t tell them.`}
                              onConfirm={async () => {
                                await api('DELETE /api/datenight/:id', { id: night.id, query: { token: '' } })
                                reload()
                              }}
                            />
                          }
                        >
                          {night.signups.length > 0 && (
                            <p className="mt-2 text-sm">
                              Joined: {night.signups.map((s) => `${s.name} (${s.gender})`).join(', ')}
                            </p>
                          )}
                        </ListItem>
                      ))}
                    </List>
                  )}
                </>
              )}
            </Load>
          </div>

          <div>
            <h2 className="mb-2 text-xl">Rides</h2>
            <Load request={request} skeleton={<SkeletonList rows={2} actions={<Skeleton className="w-12" />} />}>
              {({ rides }) => (
                <>
                  {rides.length === 0 && <EmptyState>No rides are posted.</EmptyState>}
                  {rides.length > 0 && (
                    <List>
                      {rides.map((ride) => (
                        <ListItem
                          key={ride.id}
                          title={ride.destination}
                          detail={`${ride.kind === 'offer' ? 'Offered' : 'Needed'} by ${ride.name} · ${ride.whenText}`}
                          actions={
                            <ConfirmButton
                              label="Delete"
                              title={`Delete the ride to ${ride.destination}?`}
                              detail={`${ride.signups.length} people have signed up. The site doesn’t tell them.`}
                              onConfirm={async () => {
                                await api('DELETE /api/rides/:id', { id: ride.id, query: { token: '' } })
                                reload()
                              }}
                            />
                          }
                        >
                          {ride.signups.length > 0 && <p className="mt-2 text-sm">Signed up: {names(ride.signups)}</p>}
                        </ListItem>
                      ))}
                    </List>
                  )}
                </>
              )}
            </Load>
          </div>
        </>
      )}
    </Section>
  )
}
