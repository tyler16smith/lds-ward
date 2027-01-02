import { ActionButton, ConfirmButton, Form, List, ListItem, Load, Skeleton, SkeletonList, TextField } from '../../components/ui'
import { Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { formatInstant } from '../../lib/dates'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import { isWardLeader } from '../../../shared/callings.ts'
import { ROLE_LABELS, ROLES, type WardRole } from '../../../shared/permissions.ts'
import Section from './Section'

type Account = Response<'GET /api/portal/accounts'>[number]

const roleOptions = ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] }))
/** Which leader an account belongs to, so their own appointments can go on their calendar. */
function LeaderField({ value }: { value?: number | null }) {
  const { data = [] } = useApi('GET /api/portal/leaders')
  const options = [
    { value: '', label: 'Not a leader with appointments' },
    ...data.filter(isWardLeader).map((l) => ({ value: l.id, label: `${l.name}, ${l.calling}` })),
  ]
  // Starts over once the names arrive, because the field keeps whatever it first had.
  return (
    <Select
      key={data.length}
      label="Which leader they are"
      name="leaderId"
      options={options}
      defaultValue={value ?? ''}
      hint="Lets them put that leader’s appointments on their own calendar."
    />
  )
}

/** Where they are in setting up an account someone made for them. */
const setupOf = ({ releasedAt, mustChangePassword, invitedAt }: Account) =>
  releasedAt
    ? 'Released, so they can’t sign in'
    : mustChangePassword && (invitedAt ? `Invited ${formatInstant(invitedAt)}, hasn’t signed in yet` : 'Not invited yet')

function NewAccount({ onDone }: { onDone: () => void }) {
  return (
    <Form
      submitLabel="Add account"
      onSave={async (form) => {
        const { text, choice, number } = read(form)
        await api('POST /api/portal/accounts', {
          body: {
            name: text('name'),
            email: text('email'),
            role: choice<WardRole>('role'),
            leaderId: number('leaderId'),
          },
        })
        onDone()
      }}
    >
      <TextField label="Name" name="name" required />
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="off"
        hint="They’ll sign in with it. Nothing is sent until you choose Send invite in the list."
        required
      />
      <Select label="Role" name="role" options={roleOptions} defaultValue="activities" />
      <LeaderField />
    </Form>
  )
}

function EditAccount({
  account,
  isMe,
  onDone,
}: {
  account: Account
  isMe: boolean
  onDone: () => void
}) {
  return (
    <Form
      submitLabel="Save account"
      onSave={async (form) => {
        const { text, choice, number } = read(form)
        const leaderId = number('leaderId')
        await api('PUT /api/portal/accounts/:id', {
          id: account.id,
          body: isMe
            ? { name: text('name'), leaderId }
            : { name: text('name'), role: choice<WardRole>('role'), leaderId },
        })
        onDone()
      }}
    >
      <TextField label="Name" name="name" defaultValue={account.name} required />
      <LeaderField value={account.leaderId} />
      {!isMe && (
        <Select label="Role" name="role" options={roleOptions} defaultValue={account.role} />
      )}
    </Form>
  )
}

export default function Accounts({ userId }: { userId: number }) {
  const request = useApi('GET /api/portal/accounts')
  const { reload } = request
  return (
    <Section
      title="Portal accounts"
      intro="Give each leader their own account, then send them an invite. They sign in with Google or choose a password. If you say which leader they are, the account ends when they’re released."
      add={{ label: 'Add account', form: <NewAccount onDone={reload} /> }}
    >
      <Load request={request} skeleton={<SkeletonList actions={<Skeleton className="w-24" />} />}>
        {(accounts) => (
          <List>
            {accounts.map((account) => (
              <ListItem
                key={account.id}
                title={account.id === userId ? `${account.name} (you)` : account.name}
                detail={[
                  account.role !== 'site_owner' && account.email,
                  ROLE_LABELS[account.role],
                  setupOf(account),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                edit={account.role === 'site_owner' ? undefined : {
                  title: `Edit ${account.name}’s account`,
                  form: <EditAccount account={account} isMe={account.id === userId} onDone={reload} />,
                }}
                actions={
                  account.id !== userId && account.role !== 'site_owner' && (
                    <>
                      {!account.releasedAt && account.mustChangePassword && (
                        <ActionButton
                          variant={account.invitedAt ? 'ghost' : 'secondary'}
                          onAction={() => api('POST /api/portal/accounts/:id/invite', { id: account.id }).then(reload)}
                        >
                          {account.invitedAt ? 'Send again' : 'Send invite'}
                        </ActionButton>
                      )}
                      {account.releasedAt && (
                        <ActionButton
                          onAction={() => api('POST /api/portal/accounts/:id/restore', { id: account.id }).then(reload)}
                        >
                          Let back in
                        </ActionButton>
                      )}
                      <ConfirmButton
                        label="Remove"
                      title={`Remove ${account.name}’s account?`}
                      detail="They’re signed out right away and can’t sign in again."
                      onConfirm={async () => {
                        await api('DELETE /api/portal/accounts/:id', { id: account.id })
                        reload()
                      }}
                    />
                    </>
                  )
                }
              />
            ))}
          </List>
        )}
      </Load>
    </Section>
  )
}
