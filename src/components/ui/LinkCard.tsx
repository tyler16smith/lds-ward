import type { LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from './Button'
import { SidePanel } from './SidePanel'
import { cardClass } from './styles'

const pressable = `flex gap-4 text-left transition-colors hover:bg-subtle ${cardClass}`

function Content({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <>
      <Icon aria-hidden strokeWidth={1.75} className="mt-1 size-5 shrink-0 text-pine" />
      <span>
        <span className="block font-display text-xl">{title}</span>
        <span className="mt-1 block text-sm text-muted">{children}</span>
      </span>
    </>
  )
}

/** A card that is one big link to another page. */
export function LinkCard({
  to,
  reloadDocument,
  ...content
}: {
  to: string
  /** For a link to another ward, which loads the page again. */
  reloadDocument?: boolean
  title: string
  icon: LucideIcon
  children: ReactNode
}) {
  return (
    <Link to={to} reloadDocument={reloadDocument} className={pressable}>
      <Content {...content} />
    </Link>
  )
}

/** Looks like a LinkCard, but opens a side panel. Put a Form inside. */
export function PanelCard({
  title,
  icon,
  detail,
  startOpen = false,
  children,
}: {
  title: string
  icon: LucideIcon
  /** The line under the title on the card. */
  detail: string
  /** For an address that goes straight to the form. */
  startOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(startOpen)
  return (
    <>
      <Button variant="plain" className={pressable} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Content title={title} icon={icon}>
          {detail}
        </Content>
      </Button>
      {open && (
        <SidePanel title={title} onClose={() => setOpen(false)}>
          {children}
        </SidePanel>
      )}
    </>
  )
}
