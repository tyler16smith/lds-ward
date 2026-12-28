import type { ReactNode } from 'react'
import { List, ListItem } from './List'

/** A gray bar in place of text that is still loading. Put it where the text goes, so it takes on that text's size and color. */
export function Skeleton({ className = 'w-32' }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block h-[0.75em] max-w-full rounded-full bg-current/15 motion-safe:animate-pulse ${className}`}
    />
  )
}

/** A gray box in place of a photo that is still loading. Give it the photo's size and corners. */
export function SkeletonBox({ className }: { className: string }) {
  return <div aria-hidden className={`bg-current/10 motion-safe:animate-pulse ${className}`} />
}

/** Several lines of text that are still loading. */
export function SkeletonText({ lines }: { lines: number }) {
  return Array.from({ length: lines }, (_, i) => (
    <span key={i} className="block">
      <Skeleton className={i === lines - 1 ? 'w-2/3' : 'w-full'} />
    </span>
  ))
}

const widths = ['w-40', 'w-52', 'w-36', 'w-48']

/** A List that is still loading. Match the real rows: whether they have a detail line, actions, and anything below. */
export function SkeletonList({
  rows = 4,
  detail = true,
  actions = <Skeleton className="w-20" />,
  children,
}: {
  rows?: number
  /** Pass your own lines if the detail isn't one line of text. */
  detail?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <List>
      {Array.from({ length: rows }, (_, i) => (
        <ListItem
          key={i}
          title={<Skeleton className={widths[i % widths.length]} />}
          detail={detail === true ? <Skeleton className="w-64" /> : detail}
          actions={actions}
        >
          {children}
        </ListItem>
      ))}
    </List>
  )
}

/** For when there's no shape to show yet, like a page that is still downloading. Otherwise use a skeleton. */
export function Spinner({ className = 'min-h-[70vh]' }: { className?: string }) {
  return (
    <div role="status" className={`grid place-items-center text-muted motion-safe:animate-fade-in ${className}`}>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        className="size-7 motion-safe:animate-spin"
      >
        <circle cx={12} cy={12} r={9} className="opacity-20" />
        <path d="M14.781 3.44A9 9 0 0 1 21 12" />
      </svg>
      <span className="sr-only">Loading</span>
    </div>
  )
}
