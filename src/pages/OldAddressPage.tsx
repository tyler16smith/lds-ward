import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { FIRST_WARD, OLD_PAGES } from '../../shared/wards.ts'
import { ButtonLink, Page, Spinner } from '../components/ui'

/** Addresses outside a ward that aren't a page: ones from before there were several wards, and mistakes. */
export default function OldAddressPage() {
  const { pathname, search, hash } = useLocation()
  // Vercel redirects old links, but only when they're typed exactly. This catches "/Survey" and "/calendar/".
  const next = OLD_PAGES.includes(pathname.split('/')[1].toLowerCase()) ? `/${FIRST_WARD}${pathname}` : undefined

  useEffect(() => {
    if (next) window.location.replace(next + search + hash)
  }, [next, search, hash])

  if (next) return <Spinner />
  return (
    <Page title="Page not found" intro="That link doesn’t match anything here.">
      <ButtonLink to="/#wards">Find your ward</ButtonLink>
    </Page>
  )
}
