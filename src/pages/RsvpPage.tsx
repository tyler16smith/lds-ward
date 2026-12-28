import { useState } from 'react'
import { EmptyState, Form, Load, Notice, Page, Skeleton, TextField } from '../components/ui'
import { Select } from '../components/ui/dropdowns'
import { api, type Response } from '../lib/api'
import { read } from '../lib/forms'
import { useApi } from '../lib/useApi'

type RsvpEvent = Response<'GET /api/rsvp'>[number]

function RsvpForm({ events, onDone }: { events: RsvpEvent[]; onDone: () => void }) {
  return (
    <Form
      card
      submitLabel="Send RSVP"
      onSave={async (form) => {
        const { text, number } = read(form)
        await api('POST /api/rsvp', {
          body: {
            eventId: Number(text('eventId')),
            name: text('name'),
            attending: text('attending') === 'yes',
            guests: number('guests') ?? 0,
          },
        })
        onDone()
      }}
    >
      <Select label="Event" name="eventId" options={events.map((e) => ({ value: e.id, label: e.title }))} />
      <TextField label="Your name" name="name" autoComplete="name" required />
      <Select
        label="Are you coming?"
        name="attending"
        options={[
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ]}
      />
      <TextField label="Guests you’re bringing" name="guests" type="number" min={0} max={100} defaultValue={0} required />
    </Form>
  )
}

function RsvpSkeleton() {
  return (
    <>
      <div className="mb-6">
        <p>
          <Skeleton className="w-48" />
        </p>
        <p className="text-muted">
          <Skeleton className="w-80" />
        </p>
      </div>
      {/* The real form, with nothing to pick yet. */}
      <RsvpForm events={[]} onDone={() => {}} />
    </>
  )
}

export default function RsvpPage() {
  const request = useApi('GET /api/rsvp')
  const [done, setDone] = useState(false)
  return (
    <Page title="RSVP" back={{ to: '/activities', label: 'Activities' }}>
      {done ? (
        <Notice tone="success">Thanks! Your RSVP was saved.</Notice>
      ) : (
        <Load request={request} skeleton={<RsvpSkeleton />}>
          {(events) =>
            events.length === 0 ? (
              <EmptyState>There’s no RSVP open right now.</EmptyState>
            ) : (
              <>
                <ul className="mb-6 grid gap-3">
                  {events.map((event) => (
                    <li key={event.id}>
                      <p className="font-semibold">{event.title}</p>
                      {event.details && <p className="whitespace-pre-line text-muted">{event.details}</p>}
                    </li>
                  ))}
                </ul>
                <RsvpForm events={events} onDone={() => setDone(true)} />
              </>
            )
          }
        </Load>
      )}
    </Page>
  )
}
