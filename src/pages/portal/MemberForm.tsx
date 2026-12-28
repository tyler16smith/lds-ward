import { useRef, useState } from 'react'
import {
  GENDER_LABELS,
  GENDERS,
  ORGANIZATION_LABELS,
  organizationFor,
  ORGANIZATIONS,
  toMobile,
  type Gender,
  type Organization,
} from '../../../shared/texting.ts'
import { Checkbox, Form, TextField } from '../../components/ui'
import { Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { read } from '../../lib/forms'

type Member = Response<'GET /api/portal/members'>[number]

/** Adds a member, or edits one. */
export function MemberForm({
  member,
  phone,
  onDone,
}: {
  member?: Member
  /** Filled in for a new member, when we already know their number. */
  phone?: string
  /** Runs before the form closes. If it fails, the form stays open and says why. */
  onDone: (id: number) => unknown
}) {
  // Kept once they're added, so saving again after onDone fails doesn't add them twice.
  const savedId = useRef(member?.id)
  // They agreed at the old number, so a new one starts unchecked.
  const [newNumber, setNewNumber] = useState(false)
  return (
    <Form
      submitLabel={member ? 'Save member' : 'Add member'}
      onSave={async (form) => {
        const { text, checked, choice } = read(form)
        const gender = choice<Gender | ''>('gender')
        const body = {
          name: text('name'),
          phone: text('phone'),
          email: text('email'),
          birthday: text('birthday'),
          gender,
          organization: choice<Organization | ''>('organization') || organizationFor(gender || null),
          textConsent: checked('textConsent'),
        }
        if (savedId.current) await api('PUT /api/portal/members/:id', { id: savedId.current, body })
        else savedId.current = (await api('POST /api/portal/members', { body })).id
        await onDone(savedId.current)
      }}
    >
      <TextField label="Name" name="name" defaultValue={member?.name} required />
      <TextField
        label="Phone"
        name="phone"
        type="tel"
        defaultValue={member?.phone ?? phone ?? ''}
        onChange={(e) => setNewNumber(Boolean(member) && toMobile(e.target.value) !== member?.mobile)}
      />
      <TextField label="Email" name="email" type="email" defaultValue={member?.email ?? ''} />
      <TextField
        label="Birthday"
        name="birthday"
        defaultValue={member?.birthday ?? ''}
        placeholder="2004-05-17"
        hint="Year, month, day. Other formats are kept as typed but can’t be sorted."
      />
      <Select
        label="Gender"
        name="gender"
        defaultValue={member?.gender ?? ''}
        options={[
          { value: '', label: 'Not set' },
          ...GENDERS.map((value) => ({ value, label: GENDER_LABELS[value] })),
        ]}
      />
      <Select
        label="Organization"
        name="organization"
        // Shown as "Based on gender" when it already matches, so changing gender changes both.
        defaultValue={member?.organization === organizationFor(member?.gender) ? '' : (member?.organization ?? '')}
        options={[
          { value: '', label: 'Based on gender' },
          ...ORGANIZATIONS.map((value) => ({ value, label: ORGANIZATION_LABELS[value] })),
        ]}
      />
      <div>
        <Checkbox
          key={String(newNumber)}
          label="They agreed to get texts from the ward"
          name="textConsent"
          defaultChecked={Boolean(member?.textConsentAt) && !newNumber}
        />
        <p className="text-sm text-muted">
          Check this only if they told you so. Your name and the date are saved with it. If you change their number, the
          box clears, because they need to agree again.
        </p>
      </div>
    </Form>
  )
}
