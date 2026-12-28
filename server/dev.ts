import { serve } from '@hono/node-server'
import { app } from './app.ts'
import { sendWaiting } from './queue.ts'

const port = 3001
serve({ fetch: app.fetch, port }, () => {
  console.log(`API listening on http://localhost:${port}`)
})

// Cloudflare runs this on the real site.
setInterval(() => void sendWaiting().catch((err: unknown) => console.error('Sending waiting texts failed:', err)), 60_000)
