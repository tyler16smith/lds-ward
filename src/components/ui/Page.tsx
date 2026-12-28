import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { usePageTitle } from '../../lib/site'
import { ButtonLink } from './Button'

/** The frame of every page except the home page: title, intro, and an optional button beside the title. */
export function Page({
  title,
  intro,
  wide = false,
  compact = false,
  back,
  action,
  children,
}: {
  title: string
  intro?: ReactNode
  wide?: boolean
  /** A small title, for the later steps of a page that asks one question at a time. */
  compact?: boolean
  /** For a page that isn't in the menu: the menu page it belongs to. */
  back?: { to: string; label: string }
  action?: ReactNode
  children?: ReactNode
}) {
  usePageTitle(title)
  return (
    <main data-compact={compact || undefined} className={`mx-auto px-4 lg:px-8 ${compact ? 'pt-4 pb-8' : 'py-8 lg:py-10'} ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>
      {back && (
        <ButtonLink variant="ghost" to={back.to} className="mb-2 -ml-3">
          <ArrowLeft aria-hidden className="size-4 shrink-0" />
          {back.label}
        </ButtonLink>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={compact ? 'text-xl' : 'text-3xl md:text-4xl'}>{title}</h1>
        {action}
      </div>
      {intro && <p className={compact ? 'text-sm text-muted' : 'mt-2 text-muted'}>{intro}</p>}
      <div className={compact ? 'mt-2' : 'mt-6'}>{children}</div>
    </main>
  )
}

/**
 * A page that fills the screen edge to edge, like the inbox. It never scrolls as a whole, so its parts scroll
 * on their own. Layout sees `data-full`, sets the height and leaves out the footer. Put an <h1> inside.
 */
export function FullPage({
  title,
  className = '',
  hideWardBar = false,
  children,
}: {
  title: string
  className?: string
  /** Leaves out the bar with the ward's name on phones, for a page that needs the room. */
  hideWardBar?: boolean
  children: ReactNode
}) {
  usePageTitle(title)
  return (
    <main data-full data-no-bar={hideWardBar || undefined} className={`h-full ${className}`}>
      {children}
    </main>
  )
}
