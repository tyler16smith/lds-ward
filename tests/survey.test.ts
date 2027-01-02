import { beforeEach, describe, expect, it } from 'vitest'
import { MAX_QUESTIONS, questionField } from '../shared/survey.ts'
import { db } from '../server/db.ts'
import { surveyQuestions } from '../server/schema.ts'
import { call, form, json, leader, png, resetDatabase } from './helpers.ts'

beforeEach(resetDatabase)

const send = (fields: Record<string, string | File>) => call('POST', '/api/survey', { body: form({ fullName: 'Taylor', ...fields }) })
const problem = async (res: Response) => [res.status, ((await res.json()) as { error: string }).error]

describe('built-in questions', () => {
  it('can be turned off and on, one at a time, and aren’t saved while off', async () => {
    const { cookie } = await leader('clerk')
    const turn = (question: string, on: boolean) => call('PUT', '/api/portal/survey', { cookie, body: { question, on } })
    expect((await json('GET /api/survey')).off).toEqual([])
    for (const question of ['major', 'photo', 'major']) expect((await turn(question, false)).status).toBe(200)
    expect((await json('GET /api/survey')).off.sort()).toEqual(['major', 'photo'])

    // From a page that was open before.
    expect((await send({ major: 'Dance', hometown: 'Provo', photo: png() })).status).toBe(200)
    const [survey] = await json('GET /api/portal/surveys', { cookie })
    expect(survey.payload).toEqual({ fullName: 'Taylor', hometown: 'Provo', answers: [] })
    expect(survey.photoUrl).toBeNull()

    await turn('photo', true)
    expect((await json('GET /api/survey')).off).toEqual(['major'])
    // The member list needs these.
    expect((await turn('phone', false)).status).toBe(400)
  })
})

describe('a ward’s own questions', () => {
  it('are asked in order, and keep the words each answer was given to', async () => {
    const { cookie } = await leader('bishopric')
    const add = (body: object) => call('POST', '/api/portal/survey/questions', { cookie, body })
    await add({ label: 'Anything else?', kind: 'long', sortOrder: 2 })
    await add({ label: 'Do you sing?', kind: 'choice', choices: ['Yes', ' No ', 'Yes'], required: true, sortOrder: 1 })
    const { questions } = await json('GET /api/survey')
    expect(questions.map((q) => [q.label, q.choices])).toEqual([['Do you sing?', ['Yes', 'No']], ['Anything else?', []]])
    const [sing, other] = questions.map((q) => questionField(q.id))

    expect(await problem(await send({}))).toEqual([400, expect.stringContaining('Do you sing?')])
    expect(await problem(await send({ [sing]: 'Maybe' }))).toEqual([400, expect.stringContaining('have changed')])
    expect((await send({ [sing]: 'No', [other]: 'x'.repeat(5001) })).status).toBe(400)
    expect((await send({ [sing]: 'Yes', [other]: ' ', 'question-999': 'Made up', answers: 'Made up' })).status).toBe(200)

    await call('PUT', `/api/portal/survey/questions/${questions[0].id}`, { cookie, body: { label: 'Do you dance?', kind: 'short' } })
    await call('DELETE', `/api/portal/survey/questions/${questions[1].id}`, { cookie })
    expect((await json('GET /api/survey')).questions).toMatchObject([{ label: 'Do you dance?', kind: 'short', choices: [], required: false }])
    const surveys = await json('GET /api/portal/surveys', { cookie })
    expect(surveys.map((s) => s.payload.answers)).toEqual([[{ question: 'Do you sing?', answer: 'Yes' }]])
    // Nobody's answers are in what the public gets.
    expect(JSON.stringify(await json('GET /api/survey'))).not.toMatch(/Yes|Taylor/)
  })

  it('need real choices, and there’s a limit', async () => {
    const { cookie } = await leader('bishopric')
    const add = (body: object) => call('POST', '/api/portal/survey/questions', { cookie, body })
    expect((await add({ label: 'One?', kind: 'choice', choices: ['A', 'A'] })).status).toBe(400)
    expect((await add({ label: ' ', kind: 'short' })).status).toBe(400)
    await db.insert(surveyQuestions).values(Array.from({ length: MAX_QUESTIONS }, () => ({ wardId: 1, label: 'Q', kind: 'short' as const })))
    expect((await add({ label: 'One more', kind: 'short' })).status).toBe(409)
  })
})
