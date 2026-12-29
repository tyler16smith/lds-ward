import { useContext, useState } from 'react'
import { useLocation } from 'react-router-dom'
import TimePicker, { TimePickerSkeleton } from '../components/TimePicker'
import { Button, ButtonLink, Card, ConfirmButton, Form, Load, Notice, Page, PanelButton, Skeleton } from '../components/ui'
import { api, ApiError, type Response } from '../lib/api'
import { formatInstant } from '../lib/dates'
import { SiteContext } from '../lib/site'
import { useApi } from '../lib/useApi'
import { useLocalTimeChoice } from '../lib/useTimeChoice'

type Appointment = Response<'GET /api/appointments/manage/:token'>

function Move({ token, slug, onDone }: { token: string; slug: string; onDone: () => void }) {
  const request = useApi('GET /api/appointments/slots', { query: { type: slug } })
  const [choice, setChoice] = useLocalTimeChoice()
  return (
    <div className="grid gap-6">
      <Load request={request} skeleton={<TimePickerSkeleton />}>
        {(open) => (
          <div>
            <TimePicker open={open} choice={choice} onChoose={setChoice} stay />
          </div>
        )}
      </Load>
      <Form
        submitLabel={choice.startsAt ? `Move to ${formatInstant(choice.startsAt)}` : 'Move appointment'}
        busyLabel="Moving…"
        onSave={async () => {
          if (!choice.startsAt) throw new Error('Choose a new time first.')
          try {
            await api('PUT /api/appointments/manage/:token', {
              token,
              body: { leaderId: choice.leaderId ?? null, startsAt: choice.startsAt },
            })
            onDone()
          } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
              setChoice({ leaderId: choice.leaderId, day: choice.day })
              request.reload()
            }
            throw err
          }
        }}
      >
        <p className="text-muted">You keep your current time until the new one is saved.</p>
      </Form>
    </div>
  )
}

function Details({ token, appointment, reload }: { token: string; appointment: Appointment; reload: () => void }) {
  const [opened] = useState(() => new Date().toISOString())
  // The text only says when, so this says where. The demo has no address.
  const address = useContext(SiteContext)?.data?.address
  const { typeName, typeSlug, leaderName, startsAt, status } = appointment
  const when = startsAt ? formatInstant(startsAt) : 'Time unknown'

  if (status === 'cancelled') {
    return (
      <Notice>
        <p>Your appointment on {when} is cancelled.</p>
        <ButtonLink to={typeSlug ? `/appt?type=${typeSlug}` : '/appt'} className="mt-3">
          Book another time
        </ButtonLink>
      </Notice>
    )
  }
  const upcoming = startsAt !== null && startsAt > opened
  return (
    <div className="grid gap-8">
      <Card>
        <h2 className="text-2xl">{when}</h2>
        <p className="mt-1 text-muted">{[typeName, leaderName].filter(Boolean).join(' · ')}</p>
        {address && <p className="mt-1 text-muted">{address}</p>}
        {upcoming && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {typeSlug && (
              <PanelButton label="Move it" title="Move your appointment">
                <Move token={token} slug={typeSlug} onDone={reload} />
              </PanelButton>
            )}
            <ConfirmButton
              variant="danger"
              label="Cancel appointment"
              title={`Cancel your appointment on ${when}?`}
              detail="Someone else can then take the time."
              onConfirm={async () => {
                await api('DELETE /api/appointments/manage/:token', { token })
                reload()
              }}
            />
          </div>
        )}
        {!upcoming && <p className="mt-4">This appointment has passed, so it can’t be changed.</p>}
      </Card>
    </div>
  )
}

function Appointment({ token }: { token: string }) {
  const request = useApi('GET /api/appointments/manage/:token', { token })
  return (
    <Load
      request={request}
      skeleton={
        <Card>
          <h2 className="text-2xl">
            <Skeleton className="w-60" />
          </h2>
          <p className="mt-1 text-muted">
            <Skeleton className="w-48" />
          </p>
          <Button disabled className="mt-4">
            Move it
          </Button>
        </Card>
      }
    >
      {(appointment) => <Details token={token} appointment={appointment} reload={request.reload} />}
    </Load>
  )
}

/** Opened from the private link people get when they book. The key sits after the #, so it stays out of page logs. */
export default function ChangeAppointmentPage() {
  const token = useLocation().hash.slice(1)
  return (
    <Page title="Your appointment" back={{ to: '/appt', label: 'Appointments' }}>
      {token ? (
        <Appointment key={token} token={token} />
      ) : (
        <Notice>This link is missing its last part. Open the whole link you saved when you booked.</Notice>
      )}
    </Page>
  )
}
