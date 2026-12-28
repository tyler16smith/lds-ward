import { useState } from 'react'
import { useHref } from 'react-router-dom'
import { type Response } from '../lib/api'
import { formatInstant } from '../lib/dates'
import { Button, ButtonLink, Notice, Page } from './ui'

export type Booked = Response<'POST /api/appointments/book'> & { askedForTexts: boolean }

/** What someone sees after booking, with the private link to change it. */
export default function BookingConfirmed({ manageToken, leaderName, startsAt, texted, askedForTexts }: Booked) {
  const [copied, setCopied] = useState(false)
  const link = `/appt/change#${manageToken}`
  // With the ward in it, unlike `link`.
  const address = useHref(link)
  return (
    <Page title="Appointment booked">
      <Notice tone="success">
        <p>
          You’re set with {leaderName}, {formatInstant(startsAt)}.{' '}
          {texted
            ? 'We’re texting you a confirmation, and we’ll remind you before it starts.'
            : askedForTexts
              ? 'We couldn’t text that number, so write it down.'
              : 'Write it down, because you won’t get a reminder.'}
        </p>
      </Notice>
      <p className="mt-6">
        {texted
          ? 'Your confirmation text has a private link to move or cancel. Here it is too.'
          : 'Save this private link. It’s the only way to move or cancel your appointment yourself.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button onClick={() => void navigator.clipboard.writeText(window.location.origin + address).then(() => setCopied(true))}>
          {copied ? 'Link copied' : 'Copy private link'}
        </Button>
        <ButtonLink variant="secondary" to={link}>
          Move or cancel
        </ButtonLink>
      </div>
    </Page>
  )
}
