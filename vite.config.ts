import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { REDIRECTS, redirectFrom, SECURITY_HEADERS } from './shared/hosting.ts'

// The design page is only here, so its short address is too.
const redirects = [...REDIRECTS, { source: '/design', destination: '/provo-ysa-172/design' }]
type Server = Parameters<Extract<NonNullable<Plugin['configurePreviewServer']>, (...args: never[]) => unknown>>[0]
function redirectOldAddresses({ middlewares }: Pick<Server, 'middlewares'>) {
  middlewares.use((req, res, next) => {
    const to = redirectFrom(new URL(req.url ?? '/', 'http://localhost'), redirects)
    if (to) {
      res.writeHead(307, { Location: to }).end()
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
      '/s/': 'http://localhost:3001',
    },
  },
  // Two copies of the same app, because a ward's links need a different preview from the front page's.
  build: { rolldownOptions: { input: ['index.html', 'ward.html'] } },
  // The same security headers as the real site, so problems show up before a deploy.
  preview: { headers: SECURITY_HEADERS },
})
