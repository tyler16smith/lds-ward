import { ButtonLink, Page } from '../components/ui'

export default function NotFoundPage() {
  return (
    <Page title="Page not found" intro="That link doesn’t match anything on the ward site.">
      <ButtonLink to="/calendar">See the ward calendar</ButtonLink>
    </Page>
  )
}
