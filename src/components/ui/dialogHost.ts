import { createContext, useContext, useEffect, useMemo, useRef } from 'react'

/** A smaller screen drawn on the page, like the demo's phone, that keeps dialogs inside itself. */
export type DialogHost = {
  /** Where dialogs go. It covers `page`, and lets clicks through while nothing is open. */
  layer: HTMLElement
  /** What a dialog covers. It can't be used while one is open. */
  page: HTMLElement
}

/** Null on ordinary pages, where a dialog covers the whole window. */
export const DialogHostContext = createContext<DialogHost | null>(null)

/** Opens and closes a dialog, over the window or inside its host. Draw the dialog in a DialogLayer. */
export function useDialog() {
  const host = useContext(DialogHostContext)
  const covering = useRef<HTMLElement | null>(null)
  const dialog = useMemo(() => {
    const uncover = () => {
      if (covering.current) covering.current.inert = false
      covering.current = null
    }
    return {
      hosted: host !== null,
      open: (element: HTMLDialogElement | null) => {
        if (!element) return
        if (!host) return element.showModal()
        // A modal always covers the window, so this isn't one. It opens before the page is covered, and closes after
        // it's uncovered, so the browser can put the focus back on the button that opened it.
        element.show()
        covering.current = host.page
        covering.current.inert = true
      },
      close: (element: HTMLDialogElement | null) => {
        uncover()
        element?.close()
      },
      uncover,
    }
  }, [host])
  // Saving can take the dialog off the page while it's still open.
  useEffect(() => dialog.uncover, [dialog])
  return dialog
}
