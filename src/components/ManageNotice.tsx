import { useState } from 'react'
import { Button, ConfirmButton, Notice } from './ui'

/** Shown to whoever opened a post with its private link. */
export default function ManageNotice({ name, onRemove }: { name: string; onRemove: () => Promise<unknown> }) {
  const [copied, setCopied] = useState(false)
  return (
    <Notice className="mb-8">
      <h2 className="text-xl">Your post is up: {name}</h2>
      <p className="mt-1">
        This page’s address is now your private link for taking it down. Save it, and don’t share it.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={() => void navigator.clipboard.writeText(window.location.href).then(() => setCopied(true))}
        >
          {copied ? 'Link copied' : 'Copy private link'}
        </Button>
        <ConfirmButton
          variant="danger"
          label="Remove post"
          title={`Remove “${name}”?`}
          detail="Everyone who joined will be removed from it too."
          onConfirm={onRemove}
        />
      </div>
    </Notice>
  )
}
