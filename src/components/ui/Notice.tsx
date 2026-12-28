import type { ReactNode } from 'react'

const tones = {
  info: 'border-edge bg-white',
  success: 'border-pine/30 bg-pine/5 text-pine',
  error: 'border-danger/30 bg-danger/5 text-danger',
}

/** A message about something that happened. Screen readers announce it. */
export function Notice({
  tone = 'info',
  className = '',
  children,
}: {
  tone?: keyof typeof tones
  className?: string
  children: ReactNode
}) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-field border px-4 py-3 ${tones[tone]} ${className}`}>
      {children}
    </div>
  )
}

/** Says why a list is empty and, where it helps, what to do about it. */
export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-field border border-dashed border-edge bg-white px-4 py-6 text-center text-muted">{children}</p>
}
