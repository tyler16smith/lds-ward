import { useState } from 'react'
import { ANSWER_KIND_LABELS, ANSWER_KINDS, BUILT_IN, BUILT_IN_LABELS, type AnswerKind } from '../../../shared/survey.ts'
import { ActionButton, ArrowLink, Checkbox, ConfirmButton, EmptyState, Form, List, ListItem, Load, Skeleton, SkeletonList, TextArea, TextField } from '../../components/ui'
import { Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Question = Response<'GET /api/survey'>['questions'][number]

function QuestionForm({ item, position, onDone }: { item?: Question; position: number; onDone: () => void }) {
  const [kind, setKind] = useState<AnswerKind>(item?.kind ?? 'short')
  return (
    <Form
      submitLabel={item ? 'Save question' : 'Add question'}
      onSave={async (form) => {
        const { text, number, checked } = read(form)
        const body = {
          label: text('label'),
          hint: text('hint'),
          kind,
          choices: text('choices').split('\n').map((choice) => choice.trim()).filter(Boolean),
          required: checked('required'),
          sortOrder: number('sortOrder') ?? 0,
        }
        if (item) await api('PUT /api/portal/survey/questions/:id', { id: item.id, body })
        else await api('POST /api/portal/survey/questions', { body })
        onDone()
      }}
    >
      <TextField label="Question" name="label" defaultValue={item?.label} maxLength={200} required />
      <TextField label="Help text" name="hint" defaultValue={item?.hint ?? ''} maxLength={300} hint="Small text under the question, like this." />
      <Select
        label="How people answer"
        options={ANSWER_KINDS.map((value) => ({ value, label: ANSWER_KIND_LABELS[value] }))}
        value={kind}
        onChange={(value) => setKind(value as AnswerKind)}
      />
      {kind === 'choice' && (
        <TextArea label="Choices" name="choices" rows={5} defaultValue={item?.choices.join('\n')} required hint="Put each one on its own line." />
      )}
      <TextField
        label="Position"
        name="sortOrder"
        type="number"
        defaultValue={item?.sortOrder ?? position}
        required
        hint="Lower numbers come first."
      />
      <Checkbox label="People have to answer" name="required" defaultChecked={item?.required} />
    </Form>
  )
}

const describe = ({ kind, choices, required }: Question) =>
  [kind === 'choice' ? `Pick one: ${choices.join(', ')}` : ANSWER_KIND_LABELS[kind], required && 'Required'].filter(Boolean).join(' · ')

/** What the ward survey asks. The answers are on the To review screen. */
export default function SurveyQuestions() {
  const request = useApi('GET /api/survey')
  const { reload, last } = request
  const next = Math.max(0, ...(last?.questions ?? []).map((question) => question.sortOrder)) + 1
  return (
    <Section
      title="Ward survey"
      intro="Choose what the survey asks. The bishopric, secretaries and clerks can read the answers, so don’t ask anything meant only for the bishop."
      actions={<ArrowLink to="/survey">See the survey</ArrowLink>}
      add={{ label: 'New question', form: <QuestionForm position={next} onDone={reload} /> }}
    >
      <section>
        <h2 className="text-2xl">Your questions</h2>
        <p className="mt-1 mb-4 text-muted">These come after the built-in ones. Changing one never changes answers people already sent.</p>
        <Load request={request} skeleton={<SkeletonList rows={2} actions={<Skeleton className="w-24" />} />}>
          {({ questions }) =>
            questions.length === 0 ? (
              <EmptyState>You haven’t added any questions.</EmptyState>
            ) : (
              <List>
                {questions.map((question) => (
                  <ListItem
                    key={question.id}
                    title={question.label}
                    detail={describe(question)}
                    edit={{ title: 'Edit question', form: <QuestionForm item={question} position={next} onDone={reload} /> }}
                    actions={
                      <ConfirmButton
                        label="Delete"
                        title={`Delete “${question.label}”?`}
                        detail="The survey stops asking it. Answers people already sent are kept."
                        onConfirm={async () => {
                          await api('DELETE /api/portal/survey/questions/:id', { id: question.id })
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
      </section>
      <section>
        <h2 className="text-2xl">Built-in questions</h2>
        <p className="mt-1 mb-4 text-muted">Name, phone, email and gender are always asked, because the member list uses them.</p>
        <Load request={request} skeleton={<SkeletonList rows={BUILT_IN.length} detail={<Skeleton className="w-12" />} />}>
          {({ off }) => (
            <List>
              {BUILT_IN.map((name) => {
                const on = !off.includes(name)
                return (
                  <ListItem
                    key={name}
                    title={BUILT_IN_LABELS[name]}
                    detail={on ? 'On' : 'Off'}
                    actions={
                      <ActionButton
                        onAction={async () => {
                          await api('PUT /api/portal/survey', { body: { question: name, on: !on } })
                          reload()
                        }}
                      >
                        {on ? 'Turn off' : 'Turn on'}
                        <span className="sr-only"> {BUILT_IN_LABELS[name]}</span>
                      </ActionButton>
                    }
                  />
                )
              })}
            </List>
          )}
        </Load>
      </section>
    </Section>
  )
}
