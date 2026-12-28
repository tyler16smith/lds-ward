import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { APPOINTMENT_TEXT_CONSENT } from '../../shared/texting.ts'
import BookingConfirmed, { type Booked } from '../components/BookingConfirmed'
import { StepDone, StepTitle } from '../components/BookingSteps'
import TimePicker, { TimePickerSkeleton } from '../components/TimePicker'
import { Button, Checkbox, Form, Load, LoadError, Page, Skeleton, TextArea, TextField } from '../components/ui'
import { api, ApiError } from '../lib/api'
import { formatInstant } from '../lib/dates'
import { read } from '../lib/forms'
import { nextStep, type Choose } from '../lib/timeChoice'
import { useApi } from '../lib/useApi'
import { useStepFocus, useTimeChoice } from '../lib/useTimeChoice'

const about = (type: { description: string | null; minutes: number }) =>
  [type.description, `${type.minutes} minutes.`].filter(Boolean).join(' ')

function TypesSkeleton() {
  return (
    <section>
      <h2 className="text-2xl">What is it for?</h2>
      <div inert className="mt-3 grid gap-2">
        {['w-40', 'w-52', 'w-60', 'w-48', 'w-40', 'w-52'].map((width, i) => (
          <Button key={i} variant="option" disabled>
            <span className="block font-semibold">
              <Skeleton className={width} />
            </span>
            <span className="block text-sm text-muted">
              <Skeleton className="w-56" />
            </span>
          </Button>
        ))}
      </div>
    </section>
  )
}

/** One question at a time: what for, who with, a day and time, then their details. */
export default function AppointmentsPage() {
  const [params, setParams] = useSearchParams()
  const slug = params.get('type') ?? ''
  const request = useApi('GET /api/appointments/slots', { query: { type: slug } })
  const [choice, setChoice] = useTimeChoice()
  const [taken, setTaken] = useState('')
  const [booked, setBooked] = useState<Booked | null>(null)
  const steps = useStepFocus(slug, choice)

  if (booked) return <BookingConfirmed {...booked} />

  // The types are the same whichever one is picked, so they stay put while its times load.
  const types = request.last?.types
  // A type that isn't listed opens only from its own link, so it isn't among the choices.
  const unlisted = request.last?.type?.slug === slug ? request.last.type : undefined
  const type = types?.find((t) => t.slug === slug) ?? unlisted ?? (types?.length === 1 ? types[0] : undefined)
  const choose: Choose = (next, options) => {
    setTaken('')
    setChoice(next, options)
  }
  const ready = request.data !== undefined && nextStep(request.data, choice) === 'done'
  const { startsAt } = choice

  async function book(form: FormData) {
    if (!type || !startsAt) throw new Error('Choose a time first.')
    const { text, checked } = read(form)
    const textsOk = checked('textsOk')
    try {
      const result = await api('POST /api/appointments/book', {
        body: {
          typeId: type.id,
          leaderId: choice.leaderId ?? null,
          startsAt,
          name: text('name'),
          phone: text('phone'),
          email: text('email'),
          notes: text('notes'),
          textsOk,
        },
      })
      setBooked({ ...result, askedForTexts: textsOk })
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
    <Page title="Schedule an appointment" intro={slug ? undefined : 'Pick what you need and choose an open time. No account required.'}>
      <div ref={steps}>
        {request.error && !types ? (
          <LoadError request={request} />
        ) : !types ? (
          slug ? <TimePickerSkeleton /> : <TypesSkeleton />
        ) : !type ? (
          <section>
            <StepTitle>What is it for?</StepTitle>
            <div className="mt-3 grid gap-2">
              {types.map((t) => (
                <Button key={t.id} variant="option" onClick={() => setParams({ type: t.slug })}>
                  <span className="block font-semibold">{t.name}</span>
                  <span className="block text-sm text-muted">{about(t)}</span>
                </Button>
              ))}
            </div>
          </section>
        ) : (
          <>
            <StepDone label="What for" onChange={types.length > 1 || unlisted ? () => setParams({}) : undefined}>
              {type.name}
              <span className="block text-sm font-normal text-muted">{about(type)}</span>
            </StepDone>
            <div className={ready || choice.leaderId !== undefined ? '' : 'mt-6'}>
              <Load request={request} skeleton={<TimePickerSkeleton />}>
                {(open) => <TimePicker open={open} choice={choice} onChoose={choose} problem={taken} />}
              </Load>
            </div>
            {/* Hidden and not gone, so changing an earlier step keeps what they typed. */}
            <section hidden={!ready} className="mt-6">
              <StepTitle>Your details</StepTitle>
              <Form
                card
                className="mt-3 grid gap-4"
                submitLabel={startsAt ? `Book ${formatInstant(startsAt)}` : 'Book this time'}
                busyLabel="Booking…"
                onSave={book}
              >
                <TextField label="Your name" name="name" autoComplete="name" required />
                <TextField label="Phone" name="phone" type="tel" autoComplete="tel" required />
                {request.last?.texts && <Checkbox label={APPOINTMENT_TEXT_CONSENT} name="textsOk" />}
                <TextField label="Email" name="email" type="email" autoComplete="email" />
                <TextArea label="Notes" name="notes" hint="Only the bishopric can read this." />
              </Form>
            </section>
          </>
        )}
      </div>
    </Page>
  )
}
