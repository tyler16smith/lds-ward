import type { Hono } from 'hono'
import { pauseInput, reportDoneInput } from '../../shared/inputs.ts'
import { notFound, only } from '../http.ts'
import { setPaused } from '../pauses.ts'
import { leaderRoute } from '../route.ts'
import { overview, setReportDone } from '../safety.ts'

/** Pausing texts, and what members report. Only the site's owner gets here, and it's about every ward. */

const ok = { ok: true } as const

export function registerSafetyRoutes(app: Hono) {
  leaderRoute(app, 'GET /api/portal/text-safety', 'text_wards', {}, () => overview())

  leaderRoute(app, 'PUT /api/portal/text-pauses', 'text_wards', { input: pauseInput }, async ({ body: { paused, ...which } }) => {
    if (!(await setPaused(which, paused))) throw notFound('That no longer exists.')
    return ok
  })

  leaderRoute(app, 'PUT /api/portal/text-reports/:id', 'text_wards', { input: reportDoneInput }, async ({ id, body }) => {
    only(await setReportDone(id, body.done), 'That report no longer exists.')
    return ok
  })
}
