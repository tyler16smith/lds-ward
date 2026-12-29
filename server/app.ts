import { DrizzleQueryError } from 'drizzle-orm'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { registerAccountRoutes } from './routes/accounts.ts'
import { registerCalendarRoutes } from './routes/calendars.ts'
import { registerLinkRoutes } from './routes/links.ts'
import { registerMessageRoutes } from './routes/messages.ts'
import { registerOutreachRoutes } from './routes/outreach.ts'
import { registerCallingRoutes } from './routes/callings.ts'
import { registerPortalRoutes } from './routes/portal.ts'
import { registerPublicRoutes } from './routes/public.ts'
import { registerSafetyRoutes } from './routes/safety.ts'
import { registerScheduleRoutes } from './routes/schedules.ts'
import { registerServiceRoutes } from './routes/services.ts'
import { registerTextRoutes } from './routes/texts.ts'

export const app = new Hono()

// The site and API share one address, so no CORS headers are sent and browsers
// block other sites from reading responses.

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  // A failed query's message lists the values it was given, which can be a member's details.
  console.error(err instanceof DrizzleQueryError ? `Query failed: ${err.cause?.message}` : err)
  return c.json({ error: 'Something went wrong. Please try again.' }, 500)
})

app.notFound((c) => c.json({ error: 'Not found' }, 404))

app.use(
  '/api/*',
  bodyLimit({
    maxSize: 5 * 1024 * 1024,
    onError: (c) => c.json({ error: 'That is too large to send.' }, 413),
  }),
)

app.use('/api/*', async (c, next) => {
  await next()
  // Responses can hold member details. Uploads set their own header.
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
})

registerPublicRoutes(app)
registerAccountRoutes(app)
registerPortalRoutes(app)
registerCallingRoutes(app)
registerScheduleRoutes(app)
registerCalendarRoutes(app)
registerLinkRoutes(app)
registerMessageRoutes(app)
registerOutreachRoutes(app)
registerTextRoutes(app)
registerSafetyRoutes(app)
registerServiceRoutes(app)
