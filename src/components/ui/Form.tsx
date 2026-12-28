import { Fragment, useId, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useAction } from '../../lib/useAction'
import { Button } from './Button'
import { Notice } from './Notice'
import { usePanel } from './panel'
import { cardClass } from './styles'

/**
 * A form that saves itself: shows errors, blocks double submits, and keeps what was typed if saving fails.
 * In a SidePanel, its buttons go in the bar at the bottom with a Cancel button, and saving closes the panel.
 */
export function Form({
  onSave,
  submitLabel,
  busyLabel = 'Saving…',
  resetOnSave = false,
  className = 'grid gap-4',
  card = false,
  children,
}: {
  onSave: (form: FormData) => Promise<unknown>
  submitLabel: string
  busyLabel?: string
  /** For a form that stays on the page. One in a SidePanel closes instead. */
  resetOnSave?: boolean
  className?: string
  /** Puts the form on its own white card. Use it when the form sits straight on the page. */
  card?: boolean
  children: ReactNode
}) {
  const id = useId()
  const panel = usePanel()
  const { busy, error, run } = useAction()
  // Changing the key starts every field over, including drop-downs, which form.reset() can't clear.
  const [version, setVersion] = useState(0)
  // Keeps a second click from saving again while the panel slides away.
  const [leaving, setLeaving] = useState(false)

  const submit = (
    <Button type="submit" form={id} disabled={busy || leaving}>
      {busy ? busyLabel : submitLabel}
    </Button>
  )
  const problem = error && (
    <Notice tone="error" className={panel ? 'mb-3' : 'col-span-full'}>
      {error}
    </Notice>
  )

  return (
    <form
      id={id}
      className={card ? `${cardClass} ${className}` : className}
      onChange={() => panel?.setChanged(true)}
      onSubmit={async (e) => {
        e.preventDefault()
        if (leaving) return
        const data = new FormData(e.currentTarget)
        if (!(await run(() => onSave(data)))) return
        if (panel) {
          setLeaving(true)
          panel.close()
        } else if (resetOnSave) setVersion((v) => v + 1)
      }}
    >
      <Fragment key={version}>{children}</Fragment>
      {!panel && (
        <>
          <div className="col-span-full">{submit}</div>
          {problem}
        </>
      )}
      {panel?.bar &&
        createPortal(
          <>
            {problem}
            {panel.asking ? (
              <div role="alert" className="flex flex-wrap items-center justify-end gap-3">
                <p className="mr-auto font-semibold">Discard your changes?</p>
                <Button variant="secondary" onClick={panel.keepEditing}>
                  Keep editing
                </Button>
                <Button variant="danger" onClick={panel.close}>
                  Discard
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-3">
                <Button variant="secondary" disabled={busy} onClick={panel.close}>
                  Cancel
                </Button>
                {submit}
              </div>
            )}
          </>,
          panel.bar,
        )}
    </form>
  )
}
