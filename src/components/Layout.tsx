import { Ellipsis, House, KeyRound } from 'lucide-react'
import { Suspense, useEffect, useRef } from 'react'
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { manifestPath } from '../../shared/wards.ts'
import { api } from '../lib/api'
import { lazyPage } from '../lib/lazyPage'
import { isCurrent, isLeaderPage, leaderMenu, memberMenu } from '../lib/nav'
import { SessionContext, useSession } from '../lib/session'
import { DISCLAIMER } from '../../shared/about.ts'
import { SITE_NAME, SiteContext } from '../lib/site'
import { useAction } from '../lib/useAction'
import { useApi } from '../lib/useApi'
import { wardSlug } from '../lib/ward'
import ErrorBoundary from './ErrorBoundary'
import { Button, ButtonLink, NavList, Page, Skeleton, Spinner } from './ui'

// Only leaders see it, and drop-downs are a big download.
const AccountMenu = lazyPage(() => import('./AccountMenu'))

const footerLink = 'rounded-control px-3 py-1.5 transition-colors hover:bg-subtle'

const wardSite = { items: [{ to: '/', label: 'Ward site', icon: House }] }

/** The groups for this page, and the signed-in leader if it's a leader page. */
function useMenu() {
  const { pathname } = useLocation()
  const user = useSession().data?.user
  if (!user || !isLeaderPage(pathname)) {
    const portal = { to: '/portal', label: user ? 'Leader portal' : 'Leader sign in', icon: KeyRound }
    return { groups: memberMenu, footer: { items: [portal] } }
  }
  // Nothing in the portal opens until they replace a temporary password.
  return { groups: user.mustChangePassword ? [] : leaderMenu(user), footer: wardSite, leader: user }
}

/** The whole menu. On phones it's in a sheet, and onNavigate closes it. */
function Menu({ onNavigate }: { onNavigate?: () => void }) {
  const { groups, footer, leader } = useMenu()
  const { reload } = useSession()
  const navigate = useNavigate()
  const { busy, error, run } = useAction()
  const signOut = () =>
    run(async () => {
      await api('POST /api/portal/logout')
      onNavigate?.()
      navigate('/portal')
      reload()
    })
  return (
    <>
      {groups.map((group) => (
        <NavList key={group.title ?? 'main'} {...group} onNavigate={onNavigate} />
      ))}
      <div className="mt-auto border-t border-edge pt-3">
        {leader && !onNavigate ? (
          <Suspense fallback={null}>
            <AccountMenu name={leader.name} onSignOut={() => void signOut()} />
          </Suspense>
        ) : (
          <NavList {...footer} onNavigate={onNavigate} />
        )}
        {leader && onNavigate && (
          <div className="flex items-center justify-between gap-3 px-3 pt-2 text-sm">
            <span className="min-w-0 truncate text-muted">{leader.name}</span>
            <Button variant="ghost" className="shrink-0" disabled={busy} onClick={() => void signOut()}>
              Sign out
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="px-3 pt-2 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </>
  )
}

/** Phones and tablets: the four main pages, and a sheet with the whole menu. */
function BottomBar() {
  const sheet = useRef<HTMLDialogElement>(null)
  const { pathname } = useLocation()
  const items = useMenu().groups.flatMap((group) => group.items)
  const main = items.slice(0, 4)
  const elsewhere = !main.some((item) => isCurrent(item, pathname))
  const tab =
    'flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-muted aria-[current=page]:font-semibold aria-[current=page]:text-primary'
  return (
    <>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-edge bg-white lg:hidden">
        <ul className="mx-auto flex h-16 max-w-xl">
          {main.map((item) => (
            <li key={item.to} className="min-w-0 flex-auto px-1">
              <Link to={item.to} aria-current={isCurrent(item, pathname) ? 'page' : undefined} className={tab}>
                <item.icon aria-hidden strokeWidth={1.75} className="size-5.5" />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            </li>
          ))}
          <li className="min-w-0 flex-auto px-1">
            <Button
              variant="plain"
              aria-haspopup="dialog"
              className={`${tab} ${elsewhere ? 'font-semibold text-primary' : ''}`}
              onClick={() => sheet.current?.showModal()}
            >
              <Ellipsis aria-hidden strokeWidth={1.75} className="size-5.5" />
              More
            </Button>
          </li>
        </ul>
      </nav>
      <dialog
        ref={sheet}
        aria-label="All pages"
        className="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-xl rounded-t-card bg-white p-4 text-ink shadow-xl backdrop:bg-ink/40 lg:hidden"
      >
        <nav aria-label="All pages" className="flex flex-col gap-4">
          <Menu onNavigate={() => sheet.current?.close()} />
          <Button variant="secondary" onClick={() => sheet.current?.close()}>
            Close
          </Button>
        </nav>
      </dialog>
    </>
  )
}

/** Starts each new page at the top. The browser handles back and forward. */
function useScrollToTop() {
  const { pathname, hash } = useLocation()
  const navigation = useNavigationType()
  const lastPath = useRef(pathname)
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    if (navigation !== 'POP' && !hash) window.scrollTo(0, 0)
  }, [pathname, hash, navigation])
}

/** A leader in another ward is nobody here, so this ward's pages treat them like anyone else. */
function useWardSession() {
  const session = useApi('GET /api/portal/me', { query: wardSlug ? { ward: wardSlug } : {} })
  const elsewhere = session.data?.user && session.data.user.ward !== wardSlug
  if (!elsewhere || !session.data) return session
  const nobody = { ...session.data, user: null }
  return { ...session, data: nobody, last: nobody }
}

/** When a ward's address changed, moves an old link to the same page at the new one. */
function useNewAddress(current?: string) {
  const { pathname, search, hash } = useLocation()
  const moved = current !== undefined && current !== wardSlug
  useEffect(() => {
    if (moved) window.location.replace(`/${current}${pathname}${search}${hash}`)
  }, [moved, current, pathname, search, hash])
  return moved
}

export default function Layout() {
  const siteRequest = useApi('GET /api/site')
  const session = useWardSession()
  const site = siteRequest.data
  const { pathname } = useLocation()
  const moved = useNewAddress(site?.slug)
  useScrollToTop()

  if (moved) return <Spinner />
  if (siteRequest.error?.status === 404) {
    return (
      <Page title="We couldn’t find that ward" intro="Check the link, or look for your ward by name.">
        <ButtonLink href="/#wards">Find your ward</ButtonLink>
      </Page>
    )
  }
  const shortName = site?.shortName ?? (siteRequest.error ? SITE_NAME : <Skeleton className="w-24" />)

  return (
    <SiteContext value={siteRequest}>
      <SessionContext value={session}>
        {wardSlug && <link rel="manifest" href={manifestPath(wardSlug)} />}
        <ButtonLink
          variant="plain"
          href="#content"
          className="sr-only z-50 rounded-control bg-primary px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to content
        </ButtonLink>
        <div className="group/site lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
          <header className="sticky top-0 z-30 bg-navy px-4 py-3 text-white max-md:group-has-[main[data-no-bar]]/site:hidden lg:hidden">
            <Link to="/" className="font-display text-lg tracking-tight">
              {shortName}
            </Link>
          </header>
          <div className="sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-r border-edge p-3 lg:flex">
            <Link to="/" className="px-3 pt-3 font-display text-xl tracking-tight">
              {shortName}
            </Link>
            <nav aria-label="Main" className="flex flex-1 flex-col gap-5">
              <Menu />
            </nav>
          </div>
          {/* A FullPage gets exactly the space between the phone's bars, or the whole height on a computer. */}
          <div className="group/page flex min-h-dvh flex-col pb-16 has-[main[data-full]]:h-[calc(100dvh-3.25rem)] has-[main[data-full]]:min-h-0 max-md:has-[main[data-no-bar]]:h-dvh lg:pb-0 lg:has-[main[data-full]]:h-dvh">
            <div id="content" tabIndex={-1} className="flex-1 outline-none group-has-[main[data-full]]/page:min-h-0">
              <ErrorBoundary key={pathname.split('/')[1]}>
                <Suspense fallback={<Spinner />}>
                  <Outlet />
                </Suspense>
              </ErrorBoundary>
            </div>
            <footer className="mt-12 flex group-has-[main[data-full]]/page:hidden flex-wrap justify-between gap-x-6 gap-y-2 border-t border-edge px-4 py-6 text-sm text-muted lg:px-8">
              <p>
                {site?.wardName ?? (siteRequest.error ? SITE_NAME : <Skeleton className="w-40" />)}
                {site && ` · ${site.stakeName}`}
              </p>
              <div className="-mx-3 -my-1.5 flex flex-wrap">
                {/* Outside this ward, so it loads the page again. */}
                <ButtonLink variant="plain" href="/start" className={footerLink}>
                  Set up your ward
                </ButtonLink>
                {site?.texting && (
                  <ButtonLink variant="plain" to="/texts" className={footerLink}>
                    Texts
                  </ButtonLink>
                )}
                <ButtonLink variant="plain" to="/terms" className={footerLink}>
                  Terms of Use
                </ButtonLink>
                <ButtonLink variant="plain" to="/privacy" className={footerLink}>
                  Privacy Policy
                </ButtonLink>
              </div>
              <p className="w-full">{DISCLAIMER}</p>
            </footer>
          </div>
        </div>
        <BottomBar />
      </SessionContext>
    </SiteContext>
  )
}
