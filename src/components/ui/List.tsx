import type { ReactNode } from 'react'
import { PanelButton } from './SidePanel'

export function List({ children }: { children: ReactNode }) {
  return <ul className="min-w-0 divide-y divide-edge rounded-card border border-edge bg-white shadow-xs">{children}</ul>
}

/** One item in a List. Pass `edit` for an Edit button that opens a form in a side panel. */
export function ListItem({
  title,
  detail,
  actions,
  edit,
  children,
}: {
  title: ReactNode
  detail?: ReactNode
  actions?: ReactNode
  /** The title is the panel's heading. The label is the button, if "Edit" isn't the word. */
  edit?: { title: string; label?: string; form: ReactNode }
  children?: ReactNode
}) {
  return (
    <li className="p-4 md:px-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <div className="font-semibold break-words">{title}</div>
          {detail && <div className="text-sm break-words text-muted">{detail}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {edit && (
            <PanelButton variant="ghost" label={edit.label ?? 'Edit'} title={edit.title}>
              {edit.form}
            </PanelButton>
          )}
          {actions}
        </div>
      </div>
      {children}
    </li>
  )
}
