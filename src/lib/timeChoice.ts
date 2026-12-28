/** What someone has picked so far while booking. A null leader means "First available", and a missing one isn't picked yet. */
export type TimeChoice = { leaderId?: number | null; day?: string; startsAt?: string }
export const noChoice: TimeChoice = {}
/** `replace` leaves out the step in between, so Back skips it. */
export type Choose = (choice: TimeChoice, options?: { replace?: boolean }) => void

type Open = { leaders: { id: number }[]; times: { leaderId: number; startsAt: string }[] }

export const timesWith = <T extends Open['times'][number]>(times: T[], leaderId: number | null | undefined) =>
  times.filter((t) => !leaderId || t.leaderId === leaderId)

/** What to ask next: who, then when, then nothing. A time someone else has taken since doesn't count as picked. */
export function nextStep({ leaders, times }: Open, { leaderId, startsAt }: TimeChoice): 'who' | 'when' | 'done' {
  const known = !leaderId || leaders.some((l) => l.id === leaderId)
  if (leaders.length > 1 && (leaderId === undefined || !known)) return 'who'
  return timesWith(times, leaderId).some((t) => t.startsAt === startsAt) ? 'done' : 'when'
}
