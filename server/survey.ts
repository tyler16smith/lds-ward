import { asc } from 'drizzle-orm'
import type { SurveyForm } from '../shared/contract.ts'
import { MAX_ANSWER, questionField, type SurveyAnswer } from '../shared/survey.ts'
import { db } from './db.ts'
import { badRequest } from './http.ts'
import { surveyQuestions } from './schema.ts'
import { inWard, settingsOf, type Ward } from './ward.ts'

/** What a ward's survey asks. The public sees all of it, so name each field. */
export async function surveyFormOf(ward: Ward): Promise<SurveyForm> {
  const { surveyOff } = await settingsOf(ward)
  const questions = await db
    .select({
      id: surveyQuestions.id,
      label: surveyQuestions.label,
      hint: surveyQuestions.hint,
      kind: surveyQuestions.kind,
      choices: surveyQuestions.choices,
      required: surveyQuestions.required,
      sortOrder: surveyQuestions.sortOrder,
    })
    .from(surveyQuestions)
    .where(inWard(surveyQuestions, ward))
    .orderBy(asc(surveyQuestions.sortOrder), asc(surveyQuestions.id))
  return { off: surveyOff, questions }
}

/** The answers to a ward's own questions. Anything it doesn't ask is left out. */
export function readAnswers(form: FormData, questions: SurveyForm['questions']): SurveyAnswer[] {
  return questions.flatMap(({ id, label, kind, choices, required }) => {
    const value = form.get(questionField(id))
    const answer = typeof value === 'string' ? value.trim() : ''
    if (!answer) {
      if (required) throw badRequest(`Answer “${label}”. If you don’t see it, reload the page.`)
      return []
    }
    if (answer.length > MAX_ANSWER[kind]) throw badRequest(`Your answer to “${label}” is too long.`)
    if (kind === 'choice' && !choices.includes(answer)) {
      throw badRequest(`The choices for “${label}” have changed. Reload the page and choose again.`)
    }
    return [{ question: label, answer }]
  })
}
