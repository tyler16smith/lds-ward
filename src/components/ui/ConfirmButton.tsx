import { useId, useRef, useState } from 'react'
import { useAction } from '../../lib/useAction'
import { Button } from './Button'
import { Checkbox } from './Field'
import { Notice } from './Notice'

// Fades in and out with its backdrop. transition-discrete keeps the closed dialog on screen until it has faded, and it
// ignores clicks meanwhile, so a second click can't confirm twice.
const fade =
  'opacity-0 transition-[opacity,display,overlay] transition-discrete duration-200 ease-out open:opacity-100 starting:open:opacity-0 not-open:pointer-events-none motion-reduce:transition-none'
const fadeBackdrop =
  'backdrop:bg-ink/0 backdrop:transition-[background-color,display,overlay] backdrop:transition-discrete backdrop:duration-200 backdrop:ease-out open:backdrop:bg-ink/50 starting:open:backdrop:bg-ink/0 motion-reduce:backdrop:transition-none'

/** For anything that can't be undone, like deleting, or texting a list. Asks first, and stays open if it fails. */
export function ConfirmButton({
  label,
  title,
  detail,
  confirmLabel = label,
  cancelLabel = 'Keep it',
  variant = 'ghostDanger',
  disabled,
  option,
  onConfirm,
}: {
  label: string
  /** The question, naming what will be deleted. */
  title: string
  detail?: string
  confirmLabel?: string
  cancelLabel?: string
  /** Use "primary", "secondary" or "ghost" for something that isn't deleting. */
  variant?: 'ghostDanger' | 'danger' | 'primary' | 'secondary' | 'ghost'
  disabled?: boolean
  /** A checkbox to go with it, like "Text them about this". Starts checked, and onConfirm gets the answer. */
  option?: string
  onConfirm: (option: boolean) => Promise<unknown>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { busy, error, run } = useAction()
  const [chosen, setChosen] = useState(true)
  return (
    <>
      <Button
        variant={variant}
        disabled={disabled}
        aria-label={variant === 'ghostDanger' ? `${label}: ${title}` : undefined}
        onClick={() => dialog.current?.showModal()}
      >
        {label}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className={`m-auto w-[min(28rem,calc(100vw-2rem))] rounded-card p-6 text-left text-base font-normal text-ink shadow-xl ${fade} ${fadeBackdrop}`}
      >
        <h2 id={titleId} className="text-2xl">
          {title}
        </h2>
        {detail && <p className="mt-2 text-muted">{detail}</p>}
        {option && (
          <Checkbox className="mt-3" label={option} checked={chosen} onChange={(e) => setChosen(e.target.checked)} />
        )}
        {error && (
          <Notice tone="error" className="mt-4">
            {error}
          </Notice>
        )}
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            {cancelLabel}
          </Button>
          <Button
            variant={variant === 'ghostDanger' || variant === 'danger' ? 'danger' : 'primary'}
            disabled={busy}
            onClick={async () => {
              if (await run(() => onConfirm(chosen))) dialog.current?.close()
            }}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </dialog>
    </>
  )
}
