import { wardSlug } from '../lib/ward'
import { ButtonLink } from './ui'

/** Goes to Google and comes back signed in. Show it only when `googleSignIn` says it's set up. */
export default function GoogleSignIn() {
  return (
    <ButtonLink variant="secondary" href={`/api/portal/google?ward=${wardSlug}`} className="w-full">
      <img src="/google.svg" alt="" className="size-5" />
      Continue with Google
    </ButtonLink>
  )
}
