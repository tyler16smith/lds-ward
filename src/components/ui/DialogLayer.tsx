import { useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DialogHostContext } from './dialogHost'

/** Around a `<dialog className="peer">`. In a DialogHost, it moves the dialog there and draws what dims the page. */
export function DialogLayer({ onClickOutside, children }: { onClickOutside?: () => void; children: ReactNode }) {
  const host = useContext(DialogHostContext)
  if (!host) return children
  return createPortal(
    <>
      {children}
      <div
        aria-hidden
        onClick={onClickOutside}
        className="absolute inset-0 bg-ink/0 transition-colors duration-300 ease-out peer-open:pointer-events-auto peer-open:bg-ink/40 starting:peer-open:bg-ink/0 motion-reduce:transition-none"
      />
    </>,
    host.layer,
  )
}
