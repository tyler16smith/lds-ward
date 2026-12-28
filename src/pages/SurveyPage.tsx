import { useState } from 'react'
import { GENDER_LABELS, GENDERS, textConsent } from '../../shared/texting.ts'
import { Checkbox, Form, Notice, Page, SkeletonText, TextArea, TextField } from '../components/ui'
import { Select } from '../components/ui/dropdowns'
import { api } from '../lib/api'
import { shrinkPhoto } from '../lib/photos'
import { useSiteRequest } from '../lib/site'

export default function SurveyPage() {
  const [done, setDone] = useState(false)
  const site = useSiteRequest()
  if (done) {
    return (
      <Page title="Ward Survey">
        <Notice tone="success">Thanks! A ward leader will review your answers and add you to the directory.</Notice>
      </Page>
    )
  }
  return (
    <Page
      title="Ward survey"
      intro="Help your leaders get to know you. Only ward leaders can see your answers and photo."
      back={{ to: '/welcome', label: 'New here?' }}
    >
      <Form
        card
        submitLabel="Submit survey"
        busyLabel="Sending…"
        onSave={async (form) => {
          await shrinkPhoto(form)
          await api('POST /api/survey', { body: form })
          setDone(true)
        }}
      >
        <TextField label="Full name" name="fullName" autoComplete="name" required />
        <TextField label="Phone" name="phone" type="tel" autoComplete="tel" />
        {/* It has to name the ward, so it waits for that. Without it they can still send the survey. */}
        {site.data?.texting && <Checkbox label={textConsent(site.data.wardName)} name="textConsent" />}
        {!site.data && !site.error && (
          <div>
            <SkeletonText lines={3} />
          </div>
        )}
        <TextField label="Email" name="email" type="email" autoComplete="email" />
        <Select
          label="Gender"
          name="gender"
          hint="Tells us whether to include you with Elders Quorum or Relief Society."
          options={[
            { value: '', label: 'Choose one (optional)' },
            ...GENDERS.map((gender) => ({ value: gender, label: GENDER_LABELS[gender] })),
          ]}
        />
        <TextField label="Birthday" name="birthday" type="date" autoComplete="bday" />
        <TextField label="Hometown" name="hometown" />
        <TextField label="Major" name="major" />
        <TextField label="Year in school" name="yearInSchool" />
        <TextArea label="About you" name="about" />
        <TextField label="Photo" name="photo" type="file" accept="image/*" hint="Helps leaders put a face to your name." />
      </Form>
    </Page>
  )
}
