import { Button, Card, Checkbox, ConfirmButton, EmptyState, Form, Load, PanelButton, Skeleton, TextField } from '../../components/ui'
import { SuggestField } from '../../components/ui/dropdowns'
import { api } from '../../lib/api'
import { read } from '../../lib/forms'
import { useSiteRequest } from '../../lib/site'
import { useApi } from '../../lib/useApi'
import Section from './Section'

function AddPerson({ groupId, names, onDone }: { groupId: number; names: string[]; onDone: () => void }) {
  return (
    <Form
      submitLabel="Add person"
      onSave={async (form) => {
        const { text, checked } = read(form)
        await api('POST /api/portal/hegroups/:id/members', {
          id: groupId,
          body: { name: text('name'), apartment: text('apartment'), isLeader: checked('isLeader') },
        })
        onDone()
      }}
    >
      <SuggestField label="Name" name="name" suggestions={names} required />
      <TextField label="Apartment" name="apartment" />
      <Checkbox label="Group leader" name="isLeader" />
    </Form>
  )
}

function GroupsSkeleton() {
  return [1, 2].map((group) => (
    <Card key={group}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-display text-2xl">
            <Skeleton className="w-40" />
          </p>
          <p className="text-sm text-muted">
            <Skeleton className="w-52" />
          </p>
        </div>
        <span className="text-sm">
          <Skeleton className="w-24" />
        </span>
      </div>
      <ul className="mt-4 divide-y divide-edge">
        {[1, 2, 3, 4, 5].map((person) => (
          <li key={person} className="flex min-h-12 items-center justify-between gap-3 py-2">
            <Skeleton className="w-44" />
            <Skeleton className="w-14" />
          </li>
        ))}
      </ul>
      <Button variant="secondary" disabled className="mt-3">
        Add person
      </Button>
    </Card>
  ))
}

export default function HeGroups() {
  const request = useApi('GET /api/portal/hegroups')
  const semester = useSiteRequest().data?.semester
  const { reload } = request
  // Only suggestions, so the form still works if they don't load.
  const names = useApi('GET /api/portal/members').data?.map((member) => member.name) ?? []
  return (
    <Section
      title="Home evening groups"
      intro="The public page shows names only. Apartments stay here."
      add={{
        label: 'Add group',
        form: (
          <Form
            submitLabel="Add group"
            onSave={async (form) => {
              const { text } = read(form)
              await api('POST /api/portal/hegroups', {
                body: { name: text('name'), semester: text('semester'), leaders: text('leaders') },
              })
              reload()
            }}
          >
            <TextField label="Group name" name="name" required />
            <TextField label="Semester" name="semester" defaultValue={semester} required />
            <TextField label="Led by" name="leaders" />
          </Form>
        ),
      }}
    >
      <Load request={request} skeleton={<GroupsSkeleton />}>
        {(groups) => (
          <>
            {groups.length === 0 && <EmptyState>No groups yet.</EmptyState>}
            {groups.map((group) => (
              <Card key={group.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-2xl">{group.name}</h2>
                    <p className="text-sm text-muted">
                      {group.semester}
                      {group.leaders && ` · Led by ${group.leaders}`}
                    </p>
                  </div>
                  <ConfirmButton
                    label="Delete group"
                    title={`Delete ${group.name}?`}
                    detail={`This also removes its ${group.members.length} people from the group.`}
                    onConfirm={async () => {
                      await api('DELETE /api/portal/hegroups/:id', { id: group.id })
                      reload()
                    }}
                  />
                </div>
                <ul className="mt-4 divide-y divide-edge">
                  {group.members.map((person) => (
                    <li key={person.id} className="flex items-center justify-between gap-3 py-2">
                      <span>
                        {person.name}
                        <span className="text-sm text-muted">
                          {person.isLeader && ' · Leader'}
                          {person.apartment && ` · ${person.apartment}`}
                        </span>
                      </span>
                      <ConfirmButton
                        label="Remove"
                        title={`Remove ${person.name} from ${group.name}?`}
                        onConfirm={async () => {
                          await api('DELETE /api/portal/hegroup-members/:id', { id: person.id })
                          reload()
                        }}
                      />
                    </li>
                  ))}
                </ul>
                <PanelButton variant="secondary" className="mt-3" label="Add person" title={`Add to ${group.name}`}>
                  <AddPerson groupId={group.id} names={names} onDone={reload} />
                </PanelButton>
              </Card>
            ))}
          </>
        )}
      </Load>
    </Section>
  )
}
