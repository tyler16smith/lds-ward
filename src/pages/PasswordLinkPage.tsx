import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import GoogleSignIn from '../components/GoogleSignIn'
import { ButtonLink, Form, LoadError, Notice, Page, Spinner, TextField } from '../components/ui'
import { api, type ApiError, type Response } from '../lib/api'
import { read } from '../lib/forms'
import { useSession } from '../lib/session'

type Link = Response<'POST /api/portal/link/check'>

/** Opened from the link we email a leader. Its secret is after the #, which browsers never send to a server. */
export default function PasswordLinkPage() {
  const token = useLocation().hash.slice(1)
  const session = useSession()
  const [link, setLink] = useState<Link>()
  const [error, setError] = useState<ApiError>()
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let current = true
    api('POST /api/portal/link/check', { body: { token } }).then(
      (found) => current && setLink(found),
      (err: ApiError) => current && setError(err),
    )
    return () => {
      current = false
    }
  }, [token, tries])

  if (error) {
    return (
      <Page title="Choose your password">
        {error.status === 404 ? (
          <Notice>
            <p>This link has been used or has expired. You can get a new one from the sign-in page.</p>
            <ButtonLink to="/portal" className="mt-3">
              Go to sign in
            </ButtonLink>
          </Notice>
        ) : (
          <LoadError
            request={{
              data: undefined,
              last: undefined,
              error,
              reload: () => {
                setError(undefined)
                setTries((n) => n + 1)
              },
            }}
          />
        )}
      </Page>
    )
  }
  // Until we know whose link it is, there's no telling which screen it will be.
  if (!link) return <Spinner />
  return (
    <Page title={link.isNew ? 'Set up your account' : 'Choose a new password'}>
      <div className="max-w-md">
        {link.isNew && session.data?.googleSignIn && (
          <>
            <GoogleSignIn />
            <p className="my-4 text-center text-sm text-muted">or choose a password</p>
          </>
        )}
        <Form
          card
          submitLabel="Save and sign in"
          onSave={async (form) => {
            const { text } = read(form)
            if (text('password') !== text('repeat')) throw new Error('The passwords don’t match.')
            const { user } = await api('POST /api/portal/link/password', { body: { token, password: text('password') } })
            // A new page load, so the link's secret leaves the address and the history.
            window.location.replace(`/${user.ward}/portal`)
          }}
        >
          {/* So a password manager saves the email with it. */}
          <TextField label="Email" name="email" type="email" autoComplete="username" defaultValue={link.email} readOnly required />
          <TextField label="Password" name="password" type="password" autoComplete="new-password" minLength={12} hint="At least 12 characters." required />
          <TextField label="Password again" name="repeat" type="password" autoComplete="new-password" minLength={12} required />
        </Form>
      </div>
    </Page>
  )
}
