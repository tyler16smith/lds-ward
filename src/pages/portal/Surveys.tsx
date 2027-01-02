import { GENDER_LABELS } from '../../../shared/texting.ts'
import { ActionButton, ConfirmButton, EmptyState, List, ListItem, Load, MediaButton, Skeleton, SkeletonBox, SkeletonList } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { formatBirthday, formatInstant } from '../../lib/dates'
import { useApi } from '../../lib/useApi'

type Survey = Response<'GET /api/portal/surveys'>[number]

const questions = [
  { name: 'phone', label: 'Phone' },
  { name: 'email', label: 'Email' },
  { name: 'gender', label: 'Gender' },
  { name: 'birthday', label: 'Birthday' },
  { name: 'hometown', label: 'Hometown' },
  { name: 'major', label: 'Major' },
  { name: 'yearInSchool', label: 'Year in school' },
  { name: 'about', label: 'About' },
] as const

function answerTo(name: (typeof questions)[number]['name'], { payload }: Survey) {
  if (name === 'gender') return payload.gender && GENDER_LABELS[payload.gender]
  if (name === 'birthday') return payload.birthday && formatBirthday(payload.birthday)
  return payload[name]
}

function Answers({ survey }: { survey: Survey }) {
  return (
    <div className="mt-3 flex flex-wrap gap-4">
      {survey.photoUrl && (
        <MediaButton
          items={[{ src: survey.photoUrl, alt: `Photo sent by ${survey.payload.fullName}`, caption: survey.payload.fullName }]}
          className="size-32 shrink-0 rounded-xl"
        />
      )}
      <dl className="grid flex-1 basis-60 content-start gap-1 text-sm">
        {questions.map(({ name, label }) => {
          const answer = answerTo(name, survey)
          return (
            answer && (
              <div key={name} className="flex gap-2">
                <dt className="font-semibold">{label}</dt>
                <dd className="whitespace-pre-line">{answer}</dd>
              </div>
            )
          )
        })}
        {/* The ward's own questions can be long, so each answer goes under its question. */}
        {survey.payload.answers?.map(({ question, answer }, i) => (
          <div key={i} className="mt-1">
            <dt className="font-semibold break-words">{question}</dt>
            <dd className="break-words whitespace-pre-line">{answer}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function SurveysSkeleton() {
  return (
    <SkeletonList rows={3}>
      <div className="mt-3 flex flex-wrap gap-4">
        <SkeletonBox className="size-32 rounded-xl" />
        <div className="grid flex-1 basis-60 content-start gap-1 text-sm">
          {questions.map(({ name, label }) => (
            <p key={name} className="flex gap-2">
              <span className="font-semibold">{label}</span>
              <span>
                <Skeleton className="w-32" />
              </span>
            </p>
          ))}
        </div>
      </div>
    </SkeletonList>
  )
}

/** Surveys waiting for a leader, then the ones already added. Shown on the To review screen. */
export default function Surveys() {
  const request = useApi('GET /api/portal/surveys')
  const { reload } = request
  return (
    <section>
      <h2 className="text-2xl">Ward surveys</h2>
      <p className="mt-1 mb-4 text-muted">Anyone can send a survey, so check who it is before adding them to members.</p>
      <Load request={request} skeleton={<SurveysSkeleton />}>
        {(surveys) => {
          const waiting = surveys.filter((s) => s.status === 'pending')
          const added = surveys.filter((s) => s.status === 'added')
          const groups = [
            { title: '', rows: waiting },
            { title: 'Already added to members', rows: added },
          ].filter((group) => group.rows.length > 0)
          const lists = groups.map((group) => (
            <div key={group.title}>
              {group.title && <h3 className="mb-2 text-xl">{group.title}</h3>}
              <List>
                {group.rows.map((survey) => (
                  <ListItem
                    key={survey.id}
                    title={survey.payload.fullName}
                    detail={`Sent ${formatInstant(survey.createdAt)}`}
                    actions={
                      <>
                        {survey.status === 'pending' && (
                          <ActionButton
                            variant="secondary"
                            onAction={async () => {
                              await api('POST /api/portal/surveys/:id/add', { id: survey.id })
                              reload()
                            }}
                          >
                            Add to members
                          </ActionButton>
                        )}
                        <ConfirmButton
                          label="Delete"
                          title={`Delete ${survey.payload.fullName}’s survey?`}
                          detail={
                            survey.status === 'added'
                              ? 'Their answers are deleted. They stay in the member list.'
                              : 'Their answers and photo are deleted. This can’t be undone.'
                          }
                          onConfirm={async () => {
                            await api('DELETE /api/portal/surveys/:id', { id: survey.id })
                            reload()
                          }}
                        />
                      </>
                    }
                  >
                    <Answers survey={survey} />
                  </ListItem>
                ))}
              </List>
            </div>
          ))
          return (
            <div className="grid gap-6">
              {waiting.length === 0 && <EmptyState>No surveys are waiting.</EmptyState>}
              {lists}
            </div>
          )
        }}
      </Load>
    </section>
  )
}
