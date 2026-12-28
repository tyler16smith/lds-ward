import type { ReactNode } from 'react'

const tones = {
  soft: 'bg-subtle text-ink',
  outline: 'border border-edge bg-white text-ink',
  solid: 'bg-primary text-white',
}

/** A small label. Pass `dot` a background class, like "bg-pine", to color-code it. */
export function Badge({
  tone = 'soft',
  dot,
  children,
}: {
  tone?: keyof typeof tones
  dot?: string
  children: ReactNode
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}
    >
      {dot && <span className={`size-2 rounded-full ${dot}`} />}
      {children}
    </span>
  )
}
