import { CSPProvider } from '@base-ui/react/csp-provider'
import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { Spinner } from './components/ui'
import { lazyPage } from './lib/lazyPage'
import { wardSlug } from './lib/ward'
import OutsideWard from './OutsideWard'
import './index.css'

// The demo shows two pages side by side, each with a router of its own, so it can't be inside one.
// Being its own page load also means nothing it pretends can reach the real site.
const DemoPage = lazyPage(() => import('./pages/DemoPage'))
const isDemo = /^\/demo\/?$/i.test(window.location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Our security headers block inline <style> tags, so the drop-downs mustn't add any. */}
    <CSPProvider disableStyleElements>
      {/* Every page and link in App is inside the ward, so none of them mention it. */}
      {isDemo ? (
        <Suspense fallback={<Spinner />}>
          <DemoPage />
        </Suspense>
      ) : (
        <BrowserRouter basename={wardSlug ? `/${wardSlug}` : undefined}>
          {wardSlug ? <App /> : <OutsideWard />}
        </BrowserRouter>
      )}
    </CSPProvider>
  </StrictMode>,
)
