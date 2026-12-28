import { ChevronsUpDown, CircleUserRound, House, LogOut } from 'lucide-react'
import { DropdownMenu } from './ui/dropdowns'

/** The signed-in leader's name at the bottom of the side menu. */
export default function AccountMenu({ name, onSignOut }: { name: string; onSignOut: () => void }) {
  return (
    <DropdownMenu
      side="top"
      variant="plain"
      className="flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-left hover:bg-subtle data-popup-open:bg-subtle"
      trigger={
        <>
          <CircleUserRound aria-hidden strokeWidth={1.75} className="size-5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted" />
        </>
      }
      groups={[
        [{ label: 'Ward site', icon: House, to: '/' }],
        [{ label: 'Sign out', icon: LogOut, onSelect: onSignOut }],
      ]}
    />
  )
}
