import { useState, type ReactNode } from 'react'
import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import ErrorBoundary from '../../components/ErrorBoundary'
import GoogleSignIn from '../../components/GoogleSignIn'
import { SIGN_IN_PROBLEMS, type SignInProblem } from '../../../shared/signIn.ts'
import { Form, LoadError, Notice, Page, PanelButton, Spinner, TextField } from '../../components/ui'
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
import SurveyQuestions from './SurveyQuestions'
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
  survey: () => <SurveyQuestions />,
  'text-safety': () => <TextSafety />,
  'text-wards': () => <TextWards />,
}

const problems: Record<SignInProblem, string> = {
  declined: 'You didn’t finish on Google’s page. Try again, or use your password.',
  'no-account': 'No leader’s account uses that Google email. Try another, or ask your bishopric to add it under Portal accounts.',
  failed: 'Signing in with Google didn’t work. Try again, or use your password.',
}

/** Emails a link, for a first password or a forgotten one. */
function EmailLink() {
  const [sent, setSent] = useState(false)
  return (
    <div className="mt-4">
      {sent && (
        <Notice tone="success" className="mb-3">
          If that email has an account, a link is on its way. It works for an hour.
        </Notice>
      )}
      <PanelButton label="Set or reset your password" variant="ghost" className="-ml-3">
        <Form
          submitLabel="Email me a link"
          busyLabel="Sending…"
          onSave={async (form) => {
            setSent(false)
            await api('POST /api/portal/link', { body: { email: read(form).text('email') } })
            setSent(true)
          }}
        >
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            hint="The one your ward used for your account. We’ll send a link to choose a password."
            required
          />
        </Form>
      </PanelButton>
    </div>
  )
}

function SignIn({ google, emailLinks, onDone }: { google: boolean; emailLinks: boolean; onDone: () => void }) {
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
            <GoogleSignIn />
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
        {emailLinks && <EmailLink />}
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
    const { user, googleSignIn, emailLinks } = request.data
    if (user) return <Portal user={user} reload={request.reload} />
    return <SignIn google={googleSignIn} emailLinks={emailLinks} onDone={request.reload} />
  }
  // Until we know who this is, there's no telling which screen it will be.
  if (!request.error) return <Spinner />
  return (
    <Page title="Leader Portal">
      <LoadError request={request} />
    </Page>
  )
}
