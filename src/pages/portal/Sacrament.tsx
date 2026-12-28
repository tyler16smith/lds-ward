import { ConfirmButton, EmptyState, Form, List, ListItem, Load, Skeleton, SkeletonList, Switch, TextArea, TextField } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { formatDate } from '../../lib/dates'
import { read } from '../../lib/forms'
import { sacramentFields } from '../../lib/sacrament'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Program = Response<'GET /api/portal/sacrament'>[number]

function ProgramForm({ program, onDone }: { program?: Program; onDone: () => void }) {
  return (
    <Form
      submitLabel={program ? 'Save program' : 'Add program'}
      onSave={async (form) => {
        const { text, checked } = read(form)
        const parts = Object.fromEntries(sacramentFields.map(({ name }) => [name, text(name)]))
        const body = { ...parts, date: text('date'), published: checked('published') }
        if (program) await api('PUT /api/portal/sacrament/:id', { id: program.id, body })
        else await api('POST /api/portal/sacrament', { body })
        onDone()
      }}
    >
      <TextField label="Date" name="date" type="date" defaultValue={program?.date} required />
      {sacramentFields.map(({ name, label }) => {
        const Control = name === 'speakers' || name === 'announcements' ? TextArea : TextField
        return <Control key={name} label={label} name={name} defaultValue={program?.[name] ?? ''} />
      })}
      <Switch
        label="Publish on the site"
        name="published"
        defaultChecked={program?.published ?? true}
       
      />
    </Form>
  )
}

export default function Sacrament() {
  const request = useApi('GET /api/portal/sacrament')
  const { reload } = request
  return (
    <Section
      title="Sacrament programs"
      intro="The site shows the next published program."
      add={{ label: 'New program', form: <ProgramForm onDone={reload} /> }}
    >
      <Load request={request} skeleton={<SkeletonList rows={5} actions={<Skeleton className="w-24" />} />}>
        {(programs) =>
          programs.length === 0 ? (
            <EmptyState>No programs yet.</EmptyState>
          ) : (
            <List>
              {programs.map((program) => (
                <ListItem
                  key={program.id}
                  title={formatDate(program.date, { year: 'numeric' })}
                  detail={program.published ? 'Published' : 'Draft, not on the site'}
                  edit={{
                    title: `Edit the ${formatDate(program.date)} program`,
                    form: <ProgramForm program={program} onDone={reload} />,
                  }}
                  actions={
                    <ConfirmButton
                      label="Delete"
                      title={`Delete the ${formatDate(program.date)} program?`}
                      detail="This can’t be undone. To take it off the site and keep it, edit it and turn off publishing."
                      onConfirm={async () => {
                        await api('DELETE /api/portal/sacrament/:id', { id: program.id })
                        reload()
                      }}
                    />
                  }
                />
              ))}
            </List>
          )
        }
      </Load>
    </Section>
  )
}
