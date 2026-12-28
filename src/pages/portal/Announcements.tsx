import { Checkbox, ConfirmButton, EmptyState, Form, List, ListItem, Load, Skeleton, SkeletonList, TextArea, TextField } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Announcement = Response<'GET /api/portal/announcements'>[number]

function AnnouncementForm({
  item,
  onDone,
}: {
  item?: Announcement
  onDone: () => void
}) {
  return (
    <Form
      submitLabel={item ? 'Save announcement' : 'Post announcement'}
      onSave={async (form) => {
        const { text, number, checked } = read(form)
        const body = { body: text('body'), isNew: checked('isNew'), sortOrder: number('sortOrder') ?? 0 }
        if (item) await api('PUT /api/portal/announcements/:id', { id: item.id, body })
        else await api('POST /api/portal/announcements', { body })
        onDone()
      }}
    >
      <TextArea label="Announcement" name="body" defaultValue={item?.body} required />
      <TextField
        label="Position"
        name="sortOrder"
        type="number"
        defaultValue={item?.sortOrder ?? 0}
        required
        hint="Lower numbers come first."
      />
      <Checkbox label="Mark as new" name="isNew" defaultChecked={item?.isNew ?? true} />
    </Form>
  )
}

export default function Announcements() {
  const request = useApi('GET /api/portal/announcements')
  const { reload } = request
  return (
    <Section
      title="Announcements"
      intro="These appear on the home page."
      add={{ label: 'New announcement', form: <AnnouncementForm onDone={reload} /> }}
    >
      <Load request={request} skeleton={<SkeletonList rows={3} actions={<Skeleton className="w-24" />} />}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState>No announcements right now.</EmptyState>
          ) : (
            <List>
              {items.map((item) => (
                <ListItem
                  key={item.id}
                  title={<span className="font-normal whitespace-pre-line">{item.body}</span>}
                  detail={item.isNew && 'Marked as new'}
                  edit={{
                    title: 'Edit announcement',
                    form: <AnnouncementForm item={item} onDone={reload} />,
                  }}
                  actions={
                    <ConfirmButton
                      label="Delete"
                      title="Delete this announcement?"
                      detail={item.body}
                      onConfirm={async () => {
                        await api('DELETE /api/portal/announcements/:id', { id: item.id })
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
