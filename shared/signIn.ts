/** Why signing in with Google didn't work, in the address it sends the leader back to. */
export const SIGN_IN_PROBLEMS = ['declined', 'no-account', 'failed'] as const
export type SignInProblem = (typeof SIGN_IN_PROBLEMS)[number]
