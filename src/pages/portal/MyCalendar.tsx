import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { GOOGLE_RESULTS, type GoogleResult } from '../../../shared/calendars.ts'
import { can, type Role } from '../../../shared/permissions.ts'
import {
  ActionButton,
  ArrowLink,
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmButton,
  Load,
  Notice,
  Skeleton,
  SkeletonText,
} from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { formatInstant } from '../../lib/dates'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Data = Response<'GET /api/portal/my-calendar'>
type Google = NonNullable<Data['google']>

const results: Record<GoogleResult, { tone: 'success' | 'error'; text: string }> = {
  connected: { tone: 'success', text: 'Google Calendar is connected. Your appointments will show up there in a moment.' },
  declined: { tone: 'error', text: 'Google Calendar wasn’t connected, because you didn’t agree on Google’s page.' },
  permissions: {
    tone: 'error',
    text: 'Google Calendar wasn’t connected. Connect again and leave both boxes checked: one for the ward calendar, and one for when you’re busy.',
  },
  failed: { tone: 'error', text: 'Google Calendar didn’t finish connecting. Try again.' },
}

const changes = (count: number) => (count === 1 ? '1 change hasn’t' : `${count} changes haven’t`)

function GoogleStatus({ google }: { google: Google }) {
  if (google.revoked) {
    return (
      <Notice tone="error">
        Google stopped letting us in, so new appointments aren’t reaching your calendar and new plans don’t block bookings.
        Connect again to fix it.
      </Notice>
    )
  }
  return (
    <div className="grid gap-1 text-sm text-muted">
      <p>
        {google.waiting > 0
          ? `${changes(google.waiting)} reached Google yet. We’ll keep trying.`
          : 'Your appointments are up to date.'}
      </p>
      <p>
        {google.busyReadAt
          ? `Last checked when you’re busy: ${formatInstant(google.busyReadAt)}.`
          : 'We haven’t been able to check when you’re busy yet.'}
      </p>
    </div>
  )
}

function GoogleCard({ data, reload, onMessage }: { data: Data; reload: () => void; onMessage: (text: string) => void }) {
  const { google, mode } = data
  const connect = async () => {
    const { url } = await api('POST /api/portal/my-calendar/google')
    if (url) window.location.assign(url)
    else reload()
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl">Google Calendar</h2>
        {google && (google.revoked ? <Badge>Disconnected</Badge> : <Badge>{google.simulated ? 'Test account' : 'Connected'}</Badge>)}
      </div>
      {google?.email && <p className="mt-1 text-muted">{google.email}</p>}
      <p className="mt-2 max-w-prose">
        Appointments go on a “Ward appointments” calendar we add to your account, within a few seconds of any change. Members
        can’t book you when your main calendar says you’re busy.
      </p>
      <p className="mt-2 max-w-prose text-sm text-muted">
        We only see when you’re busy, never what you’re doing. Move or cancel appointments here, because changes you make in
        Google don’t come back.
      </p>
      {google && (
        <div className="mt-4">
          <GoogleStatus google={google} />
        </div>
      )}
      {mode === 'off' && !google ? (
        <p className="mt-4 text-sm text-muted">This isn’t set up for the ward’s site yet. You can still use the link below.</p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {(!google || google.revoked) && (
            <ActionButton variant="primary" onAction={connect}>
              {google ? 'Connect again' : 'Connect Google Calendar'}
            </ActionButton>
          )}
          {google && !google.revoked && (
            <ActionButton
              variant="secondary"
              onAction={async () => {
                await api('POST /api/portal/my-calendar/sync')
                reload()
              }}
            >
              Sync now
            </ActionButton>
          )}
          {google && (
            <ConfirmButton
              label="Disconnect"
              title="Disconnect Google Calendar?"
              detail="This removes the “Ward appointments” calendar from your Google account. Members could then book you when you’re busy."
              onConfirm={async () => {
                const { removed } = await api('DELETE /api/portal/my-calendar/google')
                onMessage(
                  removed
                    ? 'Google Calendar is disconnected.'
                    : 'Google Calendar is disconnected, but we couldn’t remove the “Ward appointments” calendar. You can delete it in Google Calendar’s settings.',
                )
                reload()
              }}
            />
          )}
        </div>
      )}
    </Card>
  )
}

function FeedCard({ feed, reload }: { feed: Data['feed']; reload: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const make = async () => {
    const made = await api('POST /api/portal/my-calendar/feed')
    setUrl(made.url)
    setCopied(false)
    reload()
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl">Apple Calendar or Outlook</h2>
        {feed && <Badge>Link made</Badge>}
      </div>
      <p className="mt-2 max-w-prose">
        Subscribe with a private link. Your calendar app checks it on its own schedule, usually about every hour, so changes
        aren’t instant.
      </p>
      <p className="mt-2 max-w-prose text-sm text-muted">
        This only sends appointments out. Your own plans don’t block bookings, so add those times under Schedules.
      </p>
      {url && (
        <div className="mt-4 grid gap-3">
          <Notice tone="success">
            Add it now, because we can’t show this link again. Don’t share it: anyone who has it can see when you have
            appointments.
          </Notice>
          <div className="flex flex-wrap items-center gap-3">
            <ArrowLink href={url.replace(/^https?:/, 'webcal:')}>Add to Apple Calendar</ArrowLink>
            <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>
              {copied ? 'Link copied' : 'Copy link for Outlook'}
            </Button>
          </div>
        </div>
      )}
      {feed && !url && (
        <p className="mt-4 text-sm text-muted">
          {feed.lastReadAt
            ? `A calendar app last checked it ${formatInstant(feed.lastReadAt)}.`
            : 'No calendar app has used it yet.'}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {feed ? (
          <>
            <ConfirmButton
              variant="secondary"
              label="Get a new link"
              title="Get a new link?"
              detail="The old one stops working right away, so you’ll need to add the new one to your calendar app."
              cancelLabel="Not now"
              onConfirm={make}
            />
            <ConfirmButton
              label="Turn off"
              title="Turn off your calendar link?"
              detail="Calendar apps using it stop getting your appointments."
              onConfirm={async () => {
                await api('DELETE /api/portal/my-calendar/feed')
                setUrl(null)
                reload()
              }}
            />
          </>
        ) : (
          <ActionButton variant="primary" onAction={make}>
            Make a private link
          </ActionButton>
        )}
      </div>
    </Card>
  )
}

function NoLeader({ role }: { role: Role }) {
  const mayFix = can(role, 'accounts')
  return (
    <Card>
      <h2 className="text-xl">Which leader are you?</h2>
      <p className="mt-2 max-w-prose">
        Your account isn’t matched to a leader yet, so we don’t know whose appointments to show.{' '}
        {mayFix
          ? 'Open Portal accounts, edit your account and choose your name.'
          : 'Ask someone in the bishopric to edit your account under Portal accounts and choose your name.'}
      </p>
      {mayFix && (
        <div className="mt-4">
          <ButtonLink to="/portal/accounts">Open Portal accounts</ButtonLink>
        </div>
      )}
    </Card>
  )
}

function CardSkeleton({ title }: { title: string }) {
  return (
    <Card>
      <h2 className="text-xl">{title}</h2>
      <div className="mt-2">
        <SkeletonText lines={4} />
      </div>
      <div className="mt-4">
        <Skeleton className="h-11 w-52" />
      </div>
    </Card>
  )
}

export default function MyCalendar({ role }: { role: Role }) {
  const request = useApi('GET /api/portal/my-calendar')
  const { reload } = request
  const [params] = useSearchParams()
  const [message, setMessage] = useState<string | null>(null)
  const result = GOOGLE_RESULTS.find((r) => r === params.get('google'))
  return (
    <Section title="Your calendar" intro="See your ward appointments on the calendar you already use.">
      <div className="grid max-w-3xl gap-6">
        {message ? <Notice>{message}</Notice> : result && <Notice tone={results[result].tone}>{results[result].text}</Notice>}
        <Load
          request={request}
          skeleton={
            <div className="grid gap-6">
              <CardSkeleton title="Google Calendar" />
              <CardSkeleton title="Apple Calendar or Outlook" />
            </div>
          }
        >
          {(data) => (
            <div className="grid gap-6">
              {data.leader ? (
                <p>
                  Showing appointments with <strong>{data.leader.name}</strong>, {data.leader.calling}. They appear as “Ward
                  appointment,” with no names or reasons.
                </p>
              ) : (
                <NoLeader role={role} />
              )}
              {(data.leader || data.google) && <GoogleCard data={data} reload={reload} onMessage={setMessage} />}
              {(data.leader || data.feed) && <FeedCard feed={data.feed} reload={reload} />}
            </div>
          )}
        </Load>
      </div>
    </Section>
  )
}
