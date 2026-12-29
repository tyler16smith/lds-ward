import { X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { DialogLayer } from './DialogLayer'
import { useDialog } from './dialogHost'
import { PanelContext, type Panel } from './panel'
import type { ButtonVariant } from './styles'

// Slides in from the right and back out. transition-discrete keeps the closed dialog on screen until it has left.
// Once open it's translate-none, not 0, because drop-downs inside are placed by the window and any transform shifts them.
const slide =
  'translate-x-[calc(100%+0.25rem)] transition-[translate,display,overlay] transition-discrete duration-300 ease-out open:translate-none starting:open:translate-x-[calc(100%+0.25rem)] motion-reduce:transition-none'
const fadeBackdrop =
  'backdrop:bg-ink/0 backdrop:transition-[background-color,display,overlay] backdrop:transition-discrete backdrop:duration-300 backdrop:ease-out open:backdrop:bg-ink/40 starting:open:backdrop:bg-ink/0 motion-reduce:backdrop:transition-none'

// Over the window, or inside a smaller screen like the demo's phone.
const overWindow = 'my-1 mr-1 ml-auto h-[calc(100dvh-0.5rem)] w-[min(28rem,calc(100vw-3rem))]'
const inHost =
  'absolute inset-y-1 right-1 left-auto z-10 m-0 h-auto w-[min(28rem,calc(100%-3rem))] open:pointer-events-auto'

const firstField = 'form :is(input, textarea, button):not([aria-hidden], [tabindex="-1"], [type="hidden"], :disabled)'

/**
 * Opens over the right side of the page, for details or a form. A Form inside puts its buttons in a bar fixed to the
 * bottom, and closes the panel once it saves. For a button that opens one, use PanelButton.
 *
 * Render it to open it, and stop rendering it in onClose, which runs once it has slid away. Escape, the close button
 * and clicking outside all close it, but ask first if a form has changes.
 */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const [element, setElement] = useState<HTMLDialogElement | null>(null)
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const [asking, setAsking] = useState(false)
  const changed = useRef(false)
  const titleId = useId()
  const dialog = useDialog()

  const leave = () => {
    if (changed.current) setAsking(true)
    else dialog.close(element)
  }

  useEffect(() => {
    if (!element) return
    dialog.open(element)
    // Start in the first field, except on touch screens, where that would open the keyboard over the form.
    if (matchMedia('(pointer: fine)').matches) {
      element.querySelector<HTMLElement>(firstField)?.focus({ preventScroll: true })
    }
    // The content covers the whole panel, so only a click outside it lands on the dialog itself. The press has to start
    // there too: a drop-down opens under the pointer, so letting go lands on its list and the click goes to the dialog.
    let pressedOutside = false
    const press = (e: PointerEvent) => {
      pressedOutside = e.target === element
    }
    const clickOutside = (e: MouseEvent) => {
      if (e.target !== element || !pressedOutside) return
      if (changed.current) setAsking(true)
      else dialog.close(element)
    }
    element.addEventListener('pointerdown', press)
    element.addEventListener('click', clickOutside)
    return () => {
      element.removeEventListener('pointerdown', press)
      element.removeEventListener('click', clickOutside)
      dialog.uncover()
    }
  }, [element, dialog])

  const panel = useMemo<Panel>(
    () => ({
      close: () => dialog.close(element),
      element,
      bar,
      setChanged: (value) => {
        changed.current = value
      },
      asking,
      keepEditing: () => setAsking(false),
    }),
    [element, bar, asking, dialog],
  )

  return (
    <DialogLayer onClickOutside={leave}>
      <dialog
        ref={setElement}
        aria-labelledby={titleId}
        onCancel={(e) => {
          // File pickers inside send this too, when someone closes them without choosing.
          if (e.target !== e.currentTarget) return
          e.preventDefault()
          leave()
        }}
        onKeyDown={(e) => {
          // The browser only does this for a dialog over the whole window.
          if (dialog.hosted && e.key === 'Escape' && !e.defaultPrevented) leave()
        }}
        onClose={(e) => {
          // A question inside, like ConfirmButton's, sends this too when it closes.
          if (e.target !== e.currentTarget) return
          const leaving = e.currentTarget.getAnimations().map((animation) => animation.finished)
          void Promise.allSettled(leaving).then(onClose)
        }}
        className={`peer ${dialog.hosted ? inHost : overWindow} max-h-none max-w-none overflow-clip rounded-card bg-canvas text-left text-base font-normal text-ink shadow-xl ${slide} ${fadeBackdrop}`}
      >
        <PanelContext value={panel}>
          <div className="flex h-full flex-col">
            <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-4 md:px-6">
              <h2 id={titleId} className="min-w-0 text-2xl break-words">
                {title}
              </h2>
              <Button variant="icon" aria-label="Close" onClick={leave}>
                <X aria-hidden className="size-4.5" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-6 md:px-6">{children}</div>
            <div ref={setBar} className="shrink-0 border-t border-edge bg-white px-4 py-3 empty:hidden md:px-6" />
          </div>
        </PanelContext>
      </dialog>
    </DialogLayer>
  )
}

/** A button that opens a SidePanel. The usual way to add or edit something: put a Form inside. */
export function PanelButton({
  label,
  title = label,
  variant,
  className,
  children,
}: {
  label: string
  /** The panel's heading, if it should say more than the button. */
  title?: string
  variant?: ButtonVariant
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant={variant} className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <SidePanel title={title} onClose={() => setOpen(false)}>
          {children}
        </SidePanel>
      )}
    </>
  )
}
