import { useState } from 'react'
import { questionField } from '../../shared/survey.ts'
import { GENDER_LABELS, GENDERS } from '../../shared/texting.ts'
import { ButtonLink, Form, Load, Notice, Page, TextArea, TextField } from '../components/ui'
import { Select } from '../components/ui/dropdowns'
import { api, type Response } from '../lib/api'
import { shrinkPhoto } from '../lib/photos'
import { useSiteRequest } from '../lib/site'
import { useApi } from '../lib/useApi'

type Survey = Response<'GET /api/survey'>

function WardQuestion({ question: { id, label, hint, kind, choices, required } }: { question: Survey['questions'][number] }) {
  const field = { label, name: questionField(id), hint: hint ?? undefined }
  if (kind === 'long') return <TextArea {...field} required={required} maxLength={5000} />
  if (kind === 'short') return <TextField {...field} required={required} maxLength={200} />
  return (
    <Select
      {...field}
      options={[
        { value: '', label: required ? 'Choose one' : 'Choose one (optional)' },
        ...choices.map((choice) => ({ value: choice, label: choice })),
      ]}
    />
  )
}

/** Everything the ward can change. While it loads, the built-in questions show, because most wards ask them. */
function WardQuestions({ survey: { off, questions } = { off: [], questions: [] } }: { survey?: Survey }) {
  const asks = (name: Survey['off'][number]) => !off.includes(name)
  return (
    <div className="grid gap-4">
      {asks('birthday') && <TextField label="Birthday" name="birthday" type="date" autoComplete="bday" />}
      {asks('hometown') && <TextField label="Hometown" name="hometown" />}
      {asks('major') && <TextField label="Major" name="major" />}
      {asks('yearInSchool') && <TextField label="Year in school" name="yearInSchool" />}
      {asks('about') && <TextArea label="About you" name="about" />}
      {asks('photo') && (
        <TextField label="Photo" name="photo" type="file" accept="image/*" hint="Helps leaders put a face to your name." />
      )}
      {questions.map((question) => (
        <WardQuestion key={question.id} question={question} />
      ))}
    </div>
  )
}

export default function SurveyPage() {
  const [done, setDone] = useState(false)
  const site = useSiteRequest()
  const survey = useApi('GET /api/survey')
  if (done) {
    return (
      <Page title="Ward Survey">
        <Notice tone="success">Thanks! A ward leader will review your answers and add you to the directory.</Notice>
        {site.data?.texting && (
          <div className="mt-6">
            <p>Want to hear about appointments and activities by text?</p>
            <ButtonLink className="mt-3" to="/texts">
              Sign up for texts
            </ButtonLink>
          </div>
        )}
      </Page>
    )
  }
  return (
    <Page
      title="Ward survey"
      intro="Help your leaders get to know you. Only ward leaders can see what you send."
      back={{ to: '/welcome', label: 'New here?' }}
    >
      <Form
        card
        submitLabel="Submit survey"
        busyLabel="Sending…"
        onSave={async (form) => {
          if (!survey.data) throw new Error('The questions haven’t loaded yet. Try again in a moment.')
          await shrinkPhoto(form)
          await api('POST /api/survey', { body: form })
          setDone(true)
        }}
      >
        <TextField label="Full name" name="fullName" autoComplete="name" required />
        <TextField label="Phone" name="phone" type="tel" autoComplete="tel" />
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
        <Load request={survey} skeleton={<WardQuestions />}>
          {(data) => <WardQuestions survey={data} />}
        </Load>
      </Form>
    </Page>
  )
}
