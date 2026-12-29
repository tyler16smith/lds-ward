import type { ReactNode } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import ErrorBoundary from '../../components/ErrorBoundary'
import { SIGN_IN_PROBLEMS, type SignInProblem } from '../../../shared/signIn.ts'
import { ButtonLink, Form, LoadError, Notice, Page, Spinner, TextField } from '../../components/ui'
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
import MyAlerts from './MyAlerts'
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
import TextSafety from './TextSafety'
import TextWards from './TextWards'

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
  'my-alerts': (user) => <MyAlerts role={user.role} />,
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
  'text-safety': () => <TextSafety />,
  'text-wards': () => <TextWards />,
}

const problems: Record<SignInProblem, string> = {
  declined: 'You didn’t finish on Google’s page. Try again, or use your password.',
  'no-account': 'No leader’s account uses that Google email. Try another, or ask your bishopric to add it under Portal accounts.',
  failed: 'Signing in with Google didn’t work. Try again, or use your password.',
}

function SignIn({ google, onDone }: { google: boolean; onDone: () => void }) {
  const [params] = useSearchParams()
  const problem = SIGN_IN_PROBLEMS.find((p) => p === params.get('google'))
  return (
    <Page title="Leader Portal" intro="For the bishopric and ward leaders.">
      <div className="max-w-md">
        {problem && (
          <Notice tone="error" className="mb-6">
            {problems[problem]}
          </Notice>
        )}
        {google && (
          <>
            <ButtonLink variant="secondary" href={`/api/portal/google?ward=${wardSlug}`} className="w-full">
              <img src="/google.svg" alt="" className="size-5" />
              Continue with Google
            </ButtonLink>
            <p className="my-4 text-center text-sm text-muted">or use your password</p>
          </>
        )}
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
    const { user, googleSignIn } = request.data
    return user ? <Portal user={user} reload={request.reload} /> : <SignIn google={googleSignIn} onDone={request.reload} />
  }
  // Until we know who this is, there's no telling which screen it will be.
  if (!request.error) return <Spinner />
  return (
    <Page title="Leader Portal">
      <LoadError request={request} />
    </Page>
  )
}
