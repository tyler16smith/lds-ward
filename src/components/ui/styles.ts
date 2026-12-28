const solid =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-4 py-1.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 md:min-h-10'

const ghost =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control px-3 py-1 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 md:min-h-9'

export const buttonClass = {
  primary: `${solid} bg-primary text-white hover:bg-primary/85`,
  /** A quieter button beside a primary one. */
  secondary: `${solid} border border-edge bg-white text-ink hover:bg-subtle`,
  /** Quieter still, for buttons that repeat. */
  soft: `${solid} bg-subtle text-ink hover:bg-edge`,
  danger: `${solid} bg-danger text-white hover:bg-danger/85`,
  /** A round button holding one icon. Give it an aria-label. */
  icon: 'inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-edge bg-white hover:bg-subtle disabled:opacity-50 md:size-10',
  /** No edge or fill until you point at it. For small actions beside an item. Add -ml-3 to line its text up with text above. */
  ghost: `${ghost} text-ink hover:bg-subtle`,
  ghostDanger: `${ghost} text-danger hover:bg-danger/10`,
  /** Turns on and off. Set aria-pressed. */
  chip: 'min-h-9 rounded-control border border-edge bg-white px-3 py-1 text-sm transition-colors hover:bg-subtle aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white',
  /** A choice in a list. Set aria-pressed. */
  option:
    'rounded-field border border-edge bg-white px-4 py-3 text-left transition-colors hover:bg-subtle aria-pressed:border-primary aria-pressed:bg-subtle aria-pressed:ring-1 aria-pressed:ring-primary',
  /** No styling of its own. */
  plain: '',
} as const

/** Add it to a button or drop-down in a toolbar to make it a plain icon on phones, where there's no room for more. */
export const phoneIconClass =
  'max-md:size-11 max-md:shrink-0 max-md:justify-center max-md:border-0 max-md:bg-transparent max-md:p-0 max-md:text-ink max-md:hover:bg-subtle'

export const cardClass = 'min-w-0 rounded-card border border-edge bg-white p-5 shadow-xs md:p-6'

// 16px text, because iPhones zoom in on anything smaller. The outline is hidden, not removed, so it still shows in
// Windows' high contrast mode, which leaves out the soft ring.
export const fieldClass =
  'w-full border border-field bg-transparent px-4 text-base transition placeholder:text-muted hover:border-line focus:border-primary focus:ring-3 focus:ring-primary/15 focus:outline-hidden'
export const oneLineClass = `${fieldClass} min-h-11 rounded-control py-1.5 md:min-h-10`

/** Shared by every drop-down, so they all look alike. */
export const dropdownClass = {
  popup:
    'max-h-[min(24rem,var(--available-height))] overflow-y-auto overscroll-contain rounded-card border border-edge bg-white p-1.5 text-ink shadow-xl outline-none',
  item: 'flex min-h-11 cursor-default items-center gap-3 rounded-lg px-3 py-1.5 outline-none select-none data-highlighted:bg-subtle md:min-h-9',
  groupTitle: 'px-3 pt-2 pb-1 text-sm text-muted',
  separator: 'mx-3 my-1.5 h-px bg-edge',
}

export type ButtonVariant = keyof typeof buttonClass
