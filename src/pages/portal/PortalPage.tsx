import type { ReactNode } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import ErrorBoundary from '../../components/ErrorBoundary'
import { Form, LoadError, Page, Spinner, TextField } from '../../components/ui'
import { api } from '../../lib/api'
import { read } from '../../lib/forms'
import { leaderMenu, type PortalSlug } from '../../lib/nav'
import { useSession, type SessionUser } from '../../lib/session'
import { wardSlug } from '../../lib/ward'
import Accounts from './Accounts'
import Announcements from './Announcements'
import Appointments from './Appointments'
import Events from './Events'
import HeGroups from './HeGroups'
import Leaders from './Leaders'
import Members from './Members'
import Messages from './Messages'
import MyCalendar from './MyCalendar'
import Outreach from './Outreach'
import Password, { PasswordForm } from './Password'
import Photos from './Photos'
import Prayers from './Prayers'
import Review from './Review'
import Sacrament from './Sacrament'
import Schedules from './Schedules'
import Signups from './Signups'
import SiteSettings from './SiteSettings'

/** The screen for each part of the menu in lib/nav.ts, which also says who sees it. */
const screens: Record<PortalSlug, (user: SessionUser) => ReactNode> = {
  accounts: (user) => <Accounts userId={user.id} />,
  announcements: () => <Announcements />,
  appointments: (user) => <Appointments role={user.role} />,
  calendar: () => <Events />,
  hegroups: () => <HeGroups />,
  leaders: (user) => <Leaders role={user.role} />,
  members: (user) => <Members role={user.role} />,
  messages: (user) => <Messages role={user.role} />,
  'my-calendar': (user) => <MyCalendar role={user.role} />,
  outreach: (user) => <Outreach userName={user.name} role={user.role} />,
  password: () => <Password />,
  photos: () => <Photos />,
  prayers: () => <Prayers />,
  review: (user) => <Review role={user.role} />,
  sacrament: () => <Sacrament />,
  schedules: (user) => <Schedules role={user.role} />,
  settings: () => <SiteSettings />,
  signups: () => <Signups />,
}

function SignIn({ onDone }: { onDone: () => void }) {
  return (
    <Page title="Leader Portal" intro="For the bishopric and ward leaders.">
      <div className="max-w-md">
        <Form
          card
          submitLabel="Sign in"
          busyLabel="Signing in…"
          onSave={async (form) => {
            const { text } = read(form)
            const { user } = await api('POST /api/portal/login', { body: { email: text('email'), password: text('password') } })
            // Leaders often start from another ward's page. Take them to their own.
            if (user.ward !== wardSlug) window.location.assign(`/${user.ward}/portal`)
            else onDone()
          }}
        >
          <TextField label="Email" name="email" type="email" autoComplete="username" required />
          <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
        </Form>
      </div>
    </Page>
  )
}

function Portal({ user, reload }: { user: SessionUser; reload: () => void }) {
  const { section } = useParams()

  if (user.mustChangePassword) {
    return (
      <Page title="Choose your password" intro="Replace the temporary password before you use the portal.">
        <div className="max-w-md">
          <PasswordForm onDone={reload} />
        </div>
      </Page>
    )
  }

  const items = leaderMenu(user).flatMap((group) => group.items)
  if (!items.some((item) => item.to === `/portal/${section}`)) return <Navigate to={items[0].to} replace />
  return <ErrorBoundary key={section}>{screens[section as PortalSlug](user)}</ErrorBoundary>
}

export default function PortalPage() {
  const request = useSession()
  if (request.data) {
    const { user } = request.data
    return user ? <Portal user={user} reload={request.reload} /> : <SignIn onDone={request.reload} />
  }
  // Until we know who this is, there's no telling which screen it will be.
  if (!request.error) return <Spinner />
  return (
    <Page title="Leader Portal">
      <LoadError request={request} />
    </Page>
  )
}
