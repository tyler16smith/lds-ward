import { HandHeart, Music } from 'lucide-react'
import { useState } from 'react'
import { api } from '../lib/api'
import { read } from '../lib/forms'
import { Form, Notice, PanelCard, TextArea, TextField } from './ui'

export type TakePartForm = 'musical' | 'prayer'

/** Ways to help on Sunday. Each opens a form over the page, and `open` is one to start with. */
export default function TakePart({ open }: { open?: TakePartForm }) {
  const [done, setDone] = useState('')
  return (
    <>
      {done && (
        <Notice tone="success" className="mb-4">
          {done}
        </Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <PanelCard
          title="Musical numbers"
          icon={Music}
          detail="Offer to sing or play in sacrament meeting."
          startOpen={open === 'musical'}
        >
          <Form
            submitLabel="Sign up"
            onSave={async (form) => {
              const { text } = read(form)
              await api('POST /api/musical', {
                body: {
                  name: text('name'),
                  piece: text('piece'),
                  preferredDate: text('preferredDate'),
                  notes: text('notes'),
                },
              })
              setDone('Thanks for signing up! A ward leader will follow up with you.')
            }}
          >
            <TextField label="Your name" name="name" autoComplete="name" required />
            <TextField label="Musical number" name="piece" required />
            <TextField label="Preferred Sunday" name="preferredDate" />
            <TextArea label="Notes" name="notes" hint="How to reach you, and who else is performing." />
          </Form>
        </PanelCard>
        <PanelCard
          title="Prayer list"
          icon={HandHeart}
          detail="Add a name for this Sunday’s ward prayer."
          startOpen={open === 'prayer'}
        >
          <Form
            submitLabel="Add name"
            onSave={async (form) => {
              const name = read(form).text('name')
              await api('POST /api/prayer', { body: { name } })
              setDone(`${name} is on the prayer list.`)
            }}
          >
            <TextField label="Name" name="name" hint="Only ward leaders see the list." required />
          </Form>
        </PanelCard>
      </div>
    </>
  )
}
