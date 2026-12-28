import { CSPProvider } from '@base-ui/react/csp-provider'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import { wardSlug } from './lib/ward'
import OutsideWard from './OutsideWard'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Our security headers block inline <style> tags, so the drop-downs mustn't add any. */}
    <CSPProvider disableStyleElements>
      {/* Every page and link in App is inside the ward, so none of them mention it. */}
      <BrowserRouter basename={wardSlug ? `/${wardSlug}` : undefined}>
        {wardSlug ? <App /> : <OutsideWard />}
      </BrowserRouter>
    </CSPProvider>
  </StrictMode>,
)
