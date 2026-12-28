import type { ReactNode } from 'react'
import { Button } from './ui'

/** The question a step asks. */
export function StepTitle({ children }: { children: ReactNode }) {
  return (
    <h2 data-step tabIndex={-1} className="scroll-mt-20 text-2xl outline-none">
      {children}
    </h2>
  )
}

/** A step that's done: what they picked, and a way to change it. */
export function StepDone({ label, onChange, children }: { label: string; onChange?: () => void; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-3 border-b border-edge py-2 motion-safe:animate-fade-in">
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        <p className="font-semibold">{children}</p>
      </div>
      {onChange && (
        <Button variant="ghost" className="-mr-3 shrink-0" aria-label={`Change ${label.toLowerCase()}`} onClick={onChange}>
          Change
        </Button>
      )}
    </div>
  )
}
