/**
 * The survey's own questions that a ward can turn off. Name, phone, email and gender are always asked,
 * because they're what goes on the member list.
 */
export const BUILT_IN = ['birthday', 'hometown', 'major', 'yearInSchool', 'about', 'photo'] as const
export type BuiltIn = (typeof BUILT_IN)[number]

export const BUILT_IN_LABELS: Record<BuiltIn, string> = {
  birthday: 'Birthday',
  hometown: 'Hometown',
  major: 'Major',
  yearInSchool: 'Year in school',
  about: 'About you',
  photo: 'Photo',
}

/** How someone answers a question a ward added. */
export const ANSWER_KINDS = ['short', 'long', 'choice'] as const
export type AnswerKind = (typeof ANSWER_KINDS)[number]

export const ANSWER_KIND_LABELS: Record<AnswerKind, string> = {
  short: 'A few words',
  long: 'A paragraph',
  choice: 'Pick one from a list',
}

export const MAX_ANSWER: Record<AnswerKind, number> = { short: 200, long: 5000, choice: 200 }
export const MAX_QUESTIONS = 30
export const MAX_CHOICES = 30

/** An answer keeps the question as it was asked, so changing or deleting the question never changes what someone said. */
export type SurveyAnswer = { question: string; answer: string }

/** The form field for a question a ward added. */
export const questionField = (id: number) => `question-${id}`
