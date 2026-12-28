import type { ReactNode } from 'react'
import { useAction } from '../../lib/useAction'
import { Button } from './Button'
import type { ButtonVariant } from './styles'

/** A button that saves something when clicked. For deleting, use ConfirmButton. */
export function ActionButton({
  onAction,
  variant = 'ghost',
  children,
}: {
  onAction: () => Promise<unknown>
  variant?: ButtonVariant
  children: ReactNode
}) {
  const { busy, error, run } = useAction()
  return (
    <>
      <Button variant={variant} disabled={busy} onClick={() => void run(onAction)}>
        {children}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
    </>
  )
}
