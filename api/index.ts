import { app } from '../server/app.ts'

// The only Vercel function. vercel.json sends every /api request here, and Hono picks the route.
export default app
