import { Link, useLocation } from 'react-router-dom'
import { isCurrent, type NavGroup } from '../../lib/nav'

/** A group of links with icons. The current page is highlighted. */
export function NavList({ title, items, onNavigate }: NavGroup & { onNavigate?: () => void }) {
  const { pathname } = useLocation()
  return (
    <div>
      {title && <p className="px-3 pb-1 text-sm text-muted">{title}</p>}
      <ul>
        {items.map((item) => {
          const { to, label, icon: Icon, color = '' } = item
          return (
            <li key={to}>
              <Link
                to={to}
                onClick={onNavigate}
                aria-current={isCurrent(item, pathname) ? 'page' : undefined}
                className="flex min-h-11 items-center gap-3 rounded-control px-3 transition-colors hover:bg-subtle aria-[current=page]:bg-subtle lg:min-h-9"
              >
                <Icon aria-hidden strokeWidth={1.75} className={`size-5 shrink-0 ${color}`} />
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
