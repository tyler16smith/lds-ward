import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// `npm run preview` sends the same security headers as Vercel, so problems show up before a deploy.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
  redirects: { source: string; destination: string }[]
  headers: { headers: { key: string; value: string }[] }[]
}
const headers = Object.fromEntries(vercel.headers[0].headers.map(({ key, value }) => [key, value]))

// The same redirects as Vercel, for addresses from before there were several wards. Each part of an address that
// starts with ":" matches anything. The design page is only here, so its short address is too.
const redirects = [...vercel.redirects, { source: '/design', destination: '/provo-ysa-172/design' }].map(
  ({ source, destination }) => ({ from: new RegExp(`^${source.replace(/:\w+/g, '([^/]+)')}$`), destination }),
)
type Server = Parameters<Extract<NonNullable<Plugin['configurePreviewServer']>, (...args: never[]) => unknown>>[0]
function redirectOldAddresses({ middlewares }: Pick<Server, 'middlewares'>) {
  middlewares.use((req, res, next) => {
    const { pathname, search } = new URL(req.url ?? '/', 'http://localhost')
    for (const { from, destination } of redirects) {
      const match = from.exec(pathname)
      if (!match) continue
      res.writeHead(307, { Location: destination.replace(/:\w+/, match[1] ?? '') + search }).end()
      return
    }
    next()
  })
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: 'old-addresses', configureServer: redirectOldAddresses, configurePreviewServer: redirectOldAddresses },
  ],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
  // Two copies of the same app, because a ward's links need a different preview from the front page's.
  build: { rolldownOptions: { input: ['index.html', 'ward.html'] } },
  preview: { headers },
})
