import { Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Spinner } from './components/ui'
import { lazyPage } from './lib/lazyPage'

// Someone at their own ward's site never sees these, so they don't download them.
const FindTextsPage = lazyPage(() => import('./pages/FindTextsPage'))
const LandingPage = lazyPage(() => import('./pages/LandingPage'))
const LinkEndedPage = lazyPage(() => import('./pages/LinkEndedPage'))
const OldAddressPage = lazyPage(() => import('./pages/OldAddressPage'))
const StartWardPage = lazyPage(() => import('./pages/StartWardPage'))

/** Every page that isn't inside a ward. App has the rest. */
export default function OutsideWard() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/start" element={<StartWardPage />} />
        <Route path="/texts" element={<FindTextsPage />} />
        <Route path="/ended" element={<LinkEndedPage />} />
        <Route path="*" element={<OldAddressPage />} />
      </Routes>
    </Suspense>
  )
}
