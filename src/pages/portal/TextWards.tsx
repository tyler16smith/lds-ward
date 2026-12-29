import { Badge, EmptyState, Form, List, ListItem, Load, SkeletonList, Switch, TextField } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Ward = Response<'GET /api/portal/text-wards'>[number]

function WardForm({ ward, onDone }: { ward: Ward; onDone: () => void }) {
  return (
    <Form
      submitLabel="Save"
      onSave={async (form) => {
        const { text, checked } = read(form)
        await api('PUT /api/portal/text-wards/:id', { id: ward.id, body: { smsName: text('smsName'), texting: checked('texting') } })
        onDone()
      }}
    >
      <TextField
        label="Name in texts"
        name="smsName"
        defaultValue={ward.wanted ?? ward.smsName ?? ''}
        maxLength={20}
        required
        hint="Up to 20 characters, and different from every other ward’s."
      />
      <Switch label="This ward can text" name="texting" defaultChecked={ward.texting} />
      <p className="text-sm text-muted">Turning it off cancels texts that are waiting, as each one comes due.</p>
    </Form>
  )
}

/** Only the site's owner sees this. A ward can't text until it's approved here. */
export default function TextWards() {
  const request = useApi('GET /api/portal/text-wards')
  return (
    <Section title="Wards that text" intro="Check that a ward is real before you let it text. Wards ask under Site settings.">
      <Load request={request} skeleton={<SkeletonList rows={3} />}>
        {(wards) =>
          wards.length === 0 ? (
            <EmptyState>No ward has asked to text yet.</EmptyState>
          ) : (
            <List>
              {wards.map((ward) => (
                <ListItem
                  key={ward.id}
                  title={
                    <span className="flex flex-wrap items-center gap-2">
                      {ward.name}
                      {ward.wanted && <Badge>Asking for “{ward.wanted}”</Badge>}
                    </span>
                  }
                  detail={[
                    ward.texting ? `Texts as “${ward.smsName}”` : 'Can’t text',
                    `${ward.people} signed up`,
                    `${ward.stake}, ${ward.city}`,
                    `/${ward.slug}`,
                  ].join(' · ')}
                  edit={{ title: ward.name, form: <WardForm ward={ward} onDone={request.reload} /> }}
                />
              ))}
            </List>
          )
        }
      </Load>
    </Section>
  )
}
