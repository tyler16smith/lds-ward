import { describe, expect, it } from 'vitest'
import { nextStep } from '../src/lib/timeChoice.ts'

const startsAt = '2027-01-10T17:00:00.000Z'
const open = { leaders: [{ id: 1 }, { id: 2 }], times: [{ leaderId: 1, startsAt }] }

describe('booking one step at a time', () => {
  it('asks who, then when', () => {
    expect(nextStep(open, {})).toBe('who')
    expect(nextStep(open, { leaderId: null })).toBe('when')
    expect(nextStep(open, { leaderId: 1, day: '2027-01-10' })).toBe('when')
    expect(nextStep(open, { leaderId: null, startsAt })).toBe('done')
  })

  it('doesn’t ask who when there is only one leader', () => {
    expect(nextStep({ ...open, leaders: [{ id: 1 }] }, {})).toBe('when')
  })

  it('asks again when the leader or time is gone', () => {
    expect(nextStep(open, { leaderId: 9, startsAt })).toBe('who')
    expect(nextStep(open, { leaderId: 2, startsAt })).toBe('when')
    expect(nextStep({ ...open, times: [] }, { leaderId: null, startsAt })).toBe('when')
  })
})
