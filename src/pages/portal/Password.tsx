import { useState } from 'react'
import { Form, Notice, TextField } from '../../components/ui'
import { api } from '../../lib/api'
import { read } from '../../lib/forms'
import Section from './Section'

export function PasswordForm({ onDone }: { onDone: () => void }) {
  return (
    <Form
      card
      submitLabel="Change password"
      resetOnSave
      onSave={async (form) => {
        const { text } = read(form)
        if (text('newPassword') !== text('repeat')) throw new Error('The new passwords don’t match.')
        await api('POST /api/portal/password', {
          body: { currentPassword: text('currentPassword'), newPassword: text('newPassword') },
        })
        onDone()
      }}
    >
      <TextField
        label="Current password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        required
      />
      <TextField
        label="New password"
        name="newPassword"
        type="password"
        autoComplete="new-password"
        minLength={12}
        hint="At least 12 characters."
        required
      />
      <TextField
        label="New password again"
        name="repeat"
        type="password"
        autoComplete="new-password"
        minLength={12}
        required
      />
    </Form>
  )
}

export default function Password() {
  const [done, setDone] = useState(false)
  return (
    <Section title="Your password" intro="Changing it signs you out everywhere else.">
      <div className="max-w-md">
        {done && (
          <Notice tone="success" className="mb-6">
            Password changed.
          </Notice>
        )}
        <PasswordForm onDone={() => setDone(true)} />
      </div>
    </Section>
  )
}
