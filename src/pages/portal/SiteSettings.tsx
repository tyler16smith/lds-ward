import { useState } from 'react'
import { Card, Form, Load, Notice, PanelButton, Skeleton, TextArea, TextField } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { read } from '../../lib/forms'
import { useSiteRequest } from '../../lib/site'
import { useApi } from '../../lib/useApi'
import Section from './Section'

/** Without `site` the fields are empty, which is what shows while the settings load. */
function SettingsForm({
  site,
  onStart = () => {},
  onSaved = () => {},
}: {
  site?: Response<'GET /api/site'>
  onStart?: () => void
  onSaved?: () => void
}) {
  return (
    <Form
      card
      className="grid gap-4 sm:grid-cols-2"
      submitLabel="Save settings"
      onSave={async (form) => {
        onStart()
        const { text } = read(form)
        await api('PUT /api/portal/settings', {
          body: {
            wardName: text('wardName'),
            shortName: text('shortName'),
            stakeName: text('stakeName'),
            city: text('city'),
            temple: text('temple'),
            tagline: text('tagline'),
            semester: text('semester'),
            sacramentTime: text('sacramentTime'),
            secondHourTime: text('secondHourTime'),
            address: text('address'),
            mapsQuery: text('mapsQuery'),
            groupmeUrl: text('groupmeUrl'),
            welcomeLetter: text('welcomeLetter'),
          },
        })
        onSaved()
      }}
    >
      <TextField label="Ward name" name="wardName" defaultValue={site?.wardName} required />
      <TextField
        label="Short name"
        name="shortName"
        defaultValue={site?.shortName}
        required
        maxLength={40}
        hint="For the menu and home screen icon, like “172nd Ward”."
      />
      <TextField label="Stake name" name="stakeName" defaultValue={site?.stakeName} required />
      <TextField label="City" name="city" defaultValue={site?.city} required hint="Shown on the home page, like “Provo, Utah”." />
      <TextField label="Temple" name="temple" defaultValue={site?.temple ?? ''} hint="The one near you, for the temple link." />
      <TextField label="Tagline" name="tagline" defaultValue={site?.tagline} required />
      <TextField
        label="Semester"
        name="semester"
        defaultValue={site?.semester}
        required
        hint="Filled in for new home evening groups."
      />
      <TextField label="Sacrament meeting time" name="sacramentTime" defaultValue={site?.sacramentTime} required />
      <TextField label="Second hour time" name="secondHourTime" defaultValue={site?.secondHourTime} required />
      <TextField label="Address" name="address" defaultValue={site?.address} required />
      <TextField
        label="Maps search"
        name="mapsQuery"
        defaultValue={site?.mapsQuery}
        required
        hint="What “Get directions” looks up."
      />
      <TextField
        label="GroupMe link"
        name="groupmeUrl"
        type="url"
        defaultValue={site?.groupmeUrl ?? ''}
        className="sm:col-span-2"
        hint="Appears on the public Welcome page, so anyone could join with it."
      />
      <TextArea
        label="Welcome letter"
        name="welcomeLetter"
        rows={10}
        defaultValue={site?.welcomeLetter}
        required
        className="sm:col-span-2"
      />
    </Form>
  )
}

/** Whether the ward can text. It asks here, and the site's owner answers. */
function Texting() {
  const request = useApi('GET /api/portal/texting')
  return (
    <Card>
      <h2 className="text-2xl">Texting</h2>
      <Load request={request} skeleton={<p className="mt-2"><Skeleton className="w-72" /></p>}>
        {({ texting, smsName, wanted }) => (
          <div className="mt-2 grid gap-3">
            <p>
              {texting ? `Your texts start with “${smsName}”.` : 'Your ward can’t text yet.'}
              {wanted && ` You asked to text as “${wanted}”. Tyler Smith, who runs this site, will check it first.`}
            </p>
            <div>
              <PanelButton label={texting ? 'Ask for another name' : wanted ? 'Change what you asked for' : 'Ask to text'} variant="secondary">
                <Form
                  submitLabel="Ask"
                  onSave={async (form) => {
                    await api('POST /api/portal/texting', { body: { smsName: read(form).text('smsName') } })
                    request.reload()
                  }}
                >
                  <TextField
                    label="Name in texts"
                    name="smsName"
                    defaultValue={wanted ?? smsName ?? ''}
                    maxLength={20}
                    required
                    hint="Every text starts with it, so keep it short, like “Orchard 7th”. Up to 20 characters."
                  />
                </Form>
              </PanelButton>
            </div>
          </div>
        )}
      </Load>
    </Card>
  )
}

export default function SiteSettings() {
  const request = useSiteRequest()
  const [saved, setSaved] = useState(false)
  return (
    <Section title="Site settings" intro="Used across the whole site.">
      <Load request={request} skeleton={<SettingsForm />}>
        {(site) => (
          <>
            {saved && <Notice tone="success">Settings saved.</Notice>}
            <SettingsForm
              site={site}
              onStart={() => setSaved(false)}
              onSaved={() => {
                setSaved(true)
                request.reload()
              }}
            />
          </>
        )}
      </Load>
      <Texting />
    </Section>
  )
}
