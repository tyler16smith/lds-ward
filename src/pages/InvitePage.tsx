import { useState } from 'react'
import { useParams } from 'react-router-dom'
import BookingConfirmed, { type Booked } from '../components/BookingConfirmed'
import { StepTitle } from '../components/BookingSteps'
import TimePicker, { TimePickerSkeleton } from '../components/TimePicker'
import { ButtonLink, Form, Load, Notice, Page, Skeleton, TextArea } from '../components/ui'
import { api, ApiError, type Response } from '../lib/api'
import { formatInstant } from '../lib/dates'
import { read } from '../lib/forms'
import { nextStep, type Choose, type TimeChoice } from '../lib/timeChoice'
import { useApi } from '../lib/useApi'
import { useStepFocus, useTimeChoice } from '../lib/useTimeChoice'

type Invite = Response<'GET /api/invite/:token'>

/** Past the first question, when what it's for shrinks to a small title. */
const started = ({ leaderId, day }: TimeChoice) => leaderId !== undefined || day !== undefined

function ChooseTime({ token, invite, onBooked }: { token: string; invite: Invite; onBooked: (booked: Booked) => void }) {
  const { firstName, type } = invite
  const request = useApi('GET /api/appointments/slots', { query: { type: type.slug } })
  const [choice, setChoice] = useTimeChoice()
  const [taken, setTaken] = useState('')
  const steps = useStepFocus(choice)
  const { startsAt } = choice
  const ready = request.data !== undefined && nextStep(request.data, choice) === 'done'
  const choose: Choose = (next, options) => {
    setTaken('')
    setChoice(next, options)
  }

  async function book(form: FormData) {
    if (!startsAt) throw new Error('Choose a time first.')
    const { text } = read(form)
    try {
      const result = await api('POST /api/invite/:token', {
        token,
        body: { leaderId: choice.leaderId ?? null, startsAt, notes: text('notes') },
      })
      onBooked({ ...result, askedForTexts: request.last?.texts ?? false })
      window.scrollTo(0, 0)
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 409)) throw err
      // Someone else took the time, so go back to what's still open. The form keeps what they typed.
      setChoice({ leaderId: choice.leaderId, day: choice.day }, { replace: true })
      setTaken(err.message)
      request.reload()
    }
  }

  return (
    <div className="grid gap-8">
      {!started(choice) && (
        <section>
          <div className="flex flex-wrap items-center gap-x-2">
            <p>
              Booking for <strong>{firstName}</strong>
            </p>
            <ButtonLink variant="ghost" to={`/appt?type=${type.slug}`}>
              Not you?
            </ButtonLink>
          </div>
          <h2 className="mt-2 text-2xl">{type.name}</h2>
          <p className="mt-1 text-muted">{[type.description, `${type.minutes} minutes.`].filter(Boolean).join(' ')}</p>
        </section>
      )}
      <div ref={steps}>
        <Load request={request} skeleton={<TimePickerSkeleton />}>
          {(open) => <TimePicker open={open} choice={choice} onChoose={choose} problem={taken} />}
        </Load>
        {/* Hidden and not gone, so changing an earlier step keeps what they typed. */}
        <section hidden={!ready} className="mt-6">
          <StepTitle>Anything to add?</StepTitle>
          <Form
            card
            className="mt-3 grid gap-4"
            submitLabel={startsAt ? `Book ${formatInstant(startsAt)}` : 'Book this time'}
            busyLabel="Booking…"
            onSave={book}
          >
            <TextArea label="Notes" name="notes" hint="Only the bishopric can read this." />
            {/* No box here, unlike /appt: lists only go to people who already agreed to texts about appointments. */}
            {request.last?.texts && (
              <p className="text-sm text-muted">
                We’ll text you a confirmation and reminders, unless you’ve stopped our texts. Reply STOP any time to stop them.
              </p>
            )}
          </Form>
        </section>
      </div>
    </div>
  )
}

function InviteSkeleton() {
  return (
    <div className="grid gap-8">
      <section>
        <p className="flex min-h-11 items-center">
          <Skeleton className="w-40" />
        </p>
        <h2 className="mt-2 text-2xl">
          <Skeleton className="w-56" />
        </h2>
        <p className="mt-1 text-muted">
          <Skeleton className="w-72" />
        </p>
      </section>
      <TimePickerSkeleton />
    </div>
  )
}

/** Opened from the link in a text to a list, so members book without typing who they are. */
export default function InvitePage() {
  const { token = '' } = useParams()
  const request = useApi('GET /api/invite/:token', { token })
  const [choice] = useTimeChoice()
  const [booked, setBooked] = useState<Booked | null>(null)
  if (booked) return <BookingConfirmed {...booked} />
  const invite = request.data
  const compact = started(choice) && !request.error && !invite?.booked
  return (
    <Page
      title={compact && invite ? invite.type.name : 'Choose a time'}
      compact={compact}
      intro={compact && (invite ? `${invite.type.minutes} minutes, for ${invite.firstName}` : <Skeleton className="w-40" />)}
    >
      {request.error?.status === 404 ? (
        <Notice>
          <p>This link has stopped working. You can still book without it.</p>
          <ButtonLink to="/appt" className="mt-3">
            Book a time
          </ButtonLink>
        </Notice>
      ) : (
        <Load request={request} skeleton={compact ? <TimePickerSkeleton /> : <InviteSkeleton />}>
          {(invite) =>
            invite.booked ? (
              <Notice tone="success">
                <p>
                  {invite.firstName}, you’ve already booked your {invite.type.name}. To move or cancel it, open the private
                  link you got when you booked, or reply to our text.
                </p>
              </Notice>
            ) : (
              <ChooseTime token={token} invite={invite} onBooked={setBooked} />
            )
          }
        </Load>
      )}
    </Page>
  )
}
