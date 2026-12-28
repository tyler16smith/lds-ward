import { ArrowUp } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { useAction } from '../../lib/useAction'
import { Button } from './Button'

/** The box at the bottom of a conversation, with notes and errors underneath. Keeps what was typed if sending fails. */
export function Composer({
  label,
  note,
  maxLength,
  disabled = false,
  onSend,
}: {
  /** Shown until someone types, and read aloud as the box's name. */
  label: string
  /** A line under the box: something to keep in mind, or why nobody can send. */
  note?: ReactNode
  maxLength?: number
  disabled?: boolean
  onSend: (text: string) => Promise<unknown>
}) {
  const noteId = useId()
  const [text, setText] = useState('')
  const { busy, error, run } = useAction()
  const ready = !disabled && !busy && text.trim() !== ''
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (ready && (await run(() => onSend(text.trim())))) setText('')
      }}
    >
      <div className="flex items-end gap-2 rounded-card border border-edge bg-white p-1.5 pl-4 shadow-xs transition focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
        {/* 16px text, because iPhones zoom in on anything smaller. */}
        <textarea
          aria-label={label}
          aria-describedby={note ? noteId : undefined}
          placeholder={label}
          rows={1}
          value={text}
          maxLength={maxLength}
          disabled={disabled}
          readOnly={busy}
          className="block field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base outline-none md:min-h-9 md:py-1.5 placeholder:text-muted disabled:cursor-not-allowed"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter alone starts a new line, so nobody sends half a text by accident.
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
          }}
        />
        <Button
          type="submit"
          variant="plain"
          aria-label={busy ? 'Sending' : 'Send'}
          disabled={!ready}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-colors hover:bg-primary/85 disabled:bg-subtle disabled:text-muted md:size-9"
        >
          <ArrowUp aria-hidden className="size-4.5" />
        </Button>
      </div>
      {(error || note) && (
        <div className="mt-2 px-4 text-sm text-muted">
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {note && <p id={noteId}>{note}</p>}
        </div>
      )}
    </form>
  )
}
