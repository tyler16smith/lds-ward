import { Menu } from '@base-ui/react/menu'
import type { LucideIcon } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useDropdownContainer } from './panel'
import { buttonClass, dropdownClass, type ButtonVariant } from './styles'

/** Goes to a page (`to`) or does something (`onSelect`). */
export type MenuItem = { label: string; icon?: LucideIcon; color?: string } & (
  | { to: string; onSelect?: never }
  | { to?: never; onSelect: () => void }
)

/** A button that opens a small menu of actions or pages. Each group gets a line between it and the next. */
export function DropdownMenu({
  trigger,
  label,
  variant = 'secondary',
  className = '',
  side = 'bottom',
  groups,
}: {
  trigger: ReactNode
  /** Needed when the button only shows an icon. */
  label?: string
  variant?: ButtonVariant
  className?: string
  side?: 'top' | 'bottom'
  groups: MenuItem[][]
}) {
  const container = useDropdownContainer()
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={label} className={`${buttonClass[variant]} ${className}`}>
        {trigger}
      </Menu.Trigger>
      <Menu.Portal container={container}>
        <Menu.Positioner side={side} align="start" sideOffset={6} className="z-50 min-w-(--anchor-width)">
          <Menu.Popup className={`${dropdownClass.popup} min-w-48`}>
            {groups.map((items, i) => (
              <Fragment key={items[0].label}>
                {i > 0 && <Menu.Separator className={dropdownClass.separator} />}
                {items.map(({ label: text, icon: Icon, color = '', to, onSelect }) => {
                  const content = (
                    <>
                      {Icon && <Icon aria-hidden strokeWidth={1.75} className={`size-5 shrink-0 ${color}`} />}
                      {text}
                    </>
                  )
                  return to ? (
                    <Menu.LinkItem key={text} closeOnClick render={<Link to={to} />} className={dropdownClass.item}>
                      {content}
                    </Menu.LinkItem>
                  ) : (
                    <Menu.Item key={text} onClick={onSelect} className={dropdownClass.item}>
                      {content}
                    </Menu.Item>
                  )
                })}
              </Fragment>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
