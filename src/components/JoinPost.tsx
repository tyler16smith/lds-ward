import { useState, type ReactNode } from 'react'
import { Button, Form, Notice, SidePanel, TextField } from './ui'

/** A Join button that opens a short form in a side panel. */
export default function JoinPost({
  label,
  title,
  full,
  onJoin,
  children,
}: {
  label: string
  /** The panel's heading, naming what they're joining. */
  title: string
  full: boolean
  onJoin: (form: FormData) => Promise<unknown>
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [joined, setJoined] = useState(false)
  return (
    <>
      {joined ? (
        <Notice tone="success">You’re on the list.</Notice>
      ) : full ? (
        <p className="text-muted">Full</p>
      ) : (
        <Button variant="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      {/* Apart from the button, so it can slide away after the button is gone. */}
      {open && (
        <SidePanel title={title} onClose={() => setOpen(false)}>
          <Form
            submitLabel={label}
            onSave={async (form) => {
              await onJoin(form)
              setJoined(true)
            }}
          >
            <TextField label="Your name" name="name" autoComplete="name" required />
            {children}
          </Form>
        </SidePanel>
      )}
    </>
  )
}
