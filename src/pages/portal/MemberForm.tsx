import { useRef } from 'react'
import {
  GENDER_LABELS,
  GENDERS,
  ORGANIZATION_LABELS,
  organizationFor,
  ORGANIZATIONS,
  type Gender,
  type Organization,
} from '../../../shared/texting.ts'
import { Form, TextField } from '../../components/ui'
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
  return (
    <Form
      submitLabel={member ? 'Save member' : 'Add member'}
      onSave={async (form) => {
        const { text, choice } = read(form)
        const gender = choice<Gender | ''>('gender')
        const body = {
          name: text('name'),
          phone: text('phone'),
          email: text('email'),
          birthday: text('birthday'),
          gender,
          organization: choice<Organization | ''>('organization') || organizationFor(gender || null),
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
        hint="Only they can sign up for texts, on the site’s Texts page."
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
    </Form>
  )
}
