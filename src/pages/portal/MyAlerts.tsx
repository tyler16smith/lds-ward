import { presidencyOf, type Role } from '../../../shared/permissions.ts'
import { ALERT_CONSENT, formatMobile, ORGANIZATION_LABELS, type TextingMode } from '../../../shared/texting.ts'
import { Badge, Card, Checkbox, ConfirmButton, Form, Load, Notice, PanelButton, Skeleton, SkeletonText, TextField } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Data = Response<'GET /api/portal/my-alerts'>

const modeNote: Partial<Record<TextingMode, string>> = {
  test: 'Texting is being tested, so only the test numbers get alerts.',
  simulated: 'Texting isn’t set up here, so no alerts are really sent.',
}

const groupOf = (role: Role) => {
  const presidency = presidencyOf(role)
  return presidency ? `the ${ORGANIZATION_LABELS[presidency]} presidency` : 'the bishopric'
}

function AlertsForm({ data, role, reload }: { data: Data; role: Role; reload: () => void }) {
  return (
    <Form
      submitLabel={data.on ? 'Save' : 'Turn on alerts'}
      onSave={async (form) => {
        const { text, checked } = read(form)
        if (!checked('agreed')) throw new Error('Check the box to agree to texts.')
        await api('PUT /api/portal/my-alerts', { body: { phone: text('phone'), agreed: true, backup: checked('backup') } })
        reload()
      }}
    >
      <TextField
        label="Your mobile number"
        name="phone"
        type="tel"
        autoComplete="tel"
        defaultValue={data.mobile ? formatMobile(data.mobile) : ''}
        hint="We’ll send a text to check it. Only you can see it here."
        required
      />
      <Checkbox label={ALERT_CONSENT} name="agreed" defaultChecked={data.on} />
      <div>
        <Checkbox label={`Also text me replies to ${groupOf(role)} that nobody else is told about`} name="backup" defaultChecked={data.backup} />
        {data.otherBackup && <p className="text-sm text-muted">{data.otherBackup} gets these now. Checking this box moves them to you.</p>}
      </div>
    </Form>
  )
}

export default function MyAlerts({ role }: { role: Role }) {
  const request = useApi('GET /api/portal/my-alerts')
  const { reload } = request
  return (
    <Section title="Your text alerts" intro="Get a text when someone replies, so you don’t have to keep checking here.">
      <div className="grid max-w-3xl gap-6">
        <Load
          request={request}
          skeleton={
            <Card>
              <h2 className="text-xl">Reply alerts</h2>
              <div className="mt-2">
                <SkeletonText lines={3} />
              </div>
              <div className="mt-4">
                <Skeleton className="h-11 w-40" />
              </div>
            </Card>
          }
        >
          {(data) => (
            <div className="grid gap-6">
              {modeNote[data.mode] && <Notice>{modeNote[data.mode]}</Notice>}
              {data.on && data.stopped && (
                <Notice tone="error">
                  This number replied STOP, so your alerts aren’t reaching you. Text START to the number they came from to get them again.
                </Notice>
              )}
              <Card>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-xl">Reply alerts</h2>
                  <Badge>{data.on ? 'On' : 'Off'}</Badge>
                </div>
                {data.on && data.mobile && <p className="mt-1 text-muted">{formatMobile(data.mobile)}</p>}
                <p className="mt-2 max-w-prose">
                  When someone answers a text or list you sent, or a text about an appointment with you, we’ll text you their
                  name and a link to answer. Answer from the link, not by replying to the alert.
                </p>
                <p className="mt-2 max-w-prose text-sm text-muted">
                  Short replies like “thanks” or a thumbs up don’t send an alert, unless you asked a question. If many people
                  reply at once, you get one text for the rest.
                </p>
                {data.on && data.backup && (
                  <p className="mt-2 max-w-prose text-sm text-muted">
                    You also hear about replies to {groupOf(role)} that nobody else is told about.
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <PanelButton label={data.on ? 'Change' : 'Turn on'} title="Your text alerts" variant={data.on ? 'secondary' : 'primary'}>
                    <AlertsForm data={data} role={role} reload={reload} />
                  </PanelButton>
                  {data.on && (
                    <ConfirmButton
                      label="Turn off"
                      title="Turn off your text alerts?"
                      detail="Replies still show under Messages. We’ll forget your number here."
                      onConfirm={async () => {
                        await api('DELETE /api/portal/my-alerts')
                        reload()
                      }}
                    />
                  )}
                </div>
              </Card>
              {!data.backup && !data.otherBackup && (
                <Notice>
                  Nobody is told about replies to {groupOf(role)} when the sender has no alerts on
                  {presidencyOf(role) ? '' : ', or when we can’t tell which group a reply is for'}. You can choose to be the one who
                  hears when you turn on alerts or change them.
                </Notice>
              )}
            </div>
          )}
        </Load>
      </div>
    </Section>
  )
}
