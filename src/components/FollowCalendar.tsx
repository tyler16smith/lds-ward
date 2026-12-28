import { CalendarSync } from 'lucide-react'
import { useState } from 'react'
import { followLinks, wardFeedPath } from '../../shared/calendars.ts'
import { useSiteRequest } from '../lib/site'
import { wardSlug } from '../lib/ward'
import { ArrowLink, Button, Card, SidePanel } from './ui'
import { phoneIconClass } from './ui/styles'

/** Follows the whole ward calendar from someone's own calendar app. */
export default function FollowCalendar() {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  // Their calendar app keeps this, so give it the ward's own address even if they came by an old one.
  const url = window.location.origin + wardFeedPath(useSiteRequest().data?.slug ?? wardSlug ?? '')
  const links = followLinks(url)
  const close = () => {
    setOpen(false)
    setCopied(false)
  }
  return (
    <>
      <Button className={phoneIconClass} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <CalendarSync aria-hidden className="size-5 shrink-0 md:size-4" />
        <span className="max-md:sr-only">Sync to my calendar</span>
      </Button>
      {open && (
        <SidePanel title="Sync to my calendar" onClose={close}>
          <p>Every ward event shows up in your own calendar, and stays up to date when something changes.</p>
          <div className="mt-4 grid gap-3">
            <Card>
              <h3 className="text-xl">Apple Calendar</h3>
              <p className="mt-1 text-sm text-muted">On your iPhone, iPad or Mac. Choose Subscribe when it asks.</p>
              <div className="mt-2 -ml-3">
                <ArrowLink href={links.apple}>Add to Apple Calendar</ArrowLink>
              </div>
            </Card>
            <Card>
              <h3 className="text-xl">Google Calendar</h3>
              <p className="mt-1 text-sm text-muted">
                Do this on a computer, because Google’s phone app can’t add calendars. It then shows up on your phone too.
                Google can take a day to show changes.
              </p>
              <div className="mt-2 -ml-3">
                <ArrowLink href={links.google}>Add to Google Calendar</ArrowLink>
              </div>
            </Card>
            <Card>
              <h3 className="text-xl">Outlook and others</h3>
              <p className="mt-1 text-sm text-muted">Copy the link, then find “Subscribe” or “Add from URL” in your calendar app.</p>
              <Button
                variant="secondary"
                className="mt-4"
                onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
              >
                {copied ? 'Link copied' : 'Copy link'}
              </Button>
            </Card>
          </div>
        </SidePanel>
      )}
    </>
  )
}
