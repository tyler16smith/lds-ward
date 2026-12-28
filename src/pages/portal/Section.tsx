import type { ReactNode } from 'react'
import { Page, PanelButton } from '../../components/ui'

/** One screen of the portal. Pass `add` for a button that opens a form in a side panel. */
export default function Section({
  title,
  intro,
  add,
  actions,
  children,
}: {
  title: string
  intro?: string
  add?: { label: string; form: ReactNode }
  /** Less common buttons, shown before `add`. */
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <Page
      title={title}
      intro={intro}
      wide
      action={
        (add || actions) && (
          <div className="flex flex-wrap items-center gap-3">
            {actions}
            {add && <PanelButton label={add.label}>{add.form}</PanelButton>}
          </div>
        )
      }
    >
      <div className="grid gap-6">{children}</div>
    </Page>
  )
}
