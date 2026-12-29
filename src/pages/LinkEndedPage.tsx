import { ButtonLink, Page } from '../components/ui'

/** Where a short link from a text goes once it has expired or been turned off. */
export default function LinkEndedPage() {
  return (
    <Page title="This link has stopped working" intro="Links in texts only last a while. Reply to the text to ask for a new one, or go to your ward’s site.">
      <ButtonLink to="/#wards">Find your ward</ButtonLink>
    </Page>
  )
}
