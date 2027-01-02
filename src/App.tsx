import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { lazyPage } from './lib/lazyPage'
import ActivitiesPage from './pages/ActivitiesPage'
import AppointmentsPage from './pages/AppointmentsPage'
import BirthdaysPage from './pages/BirthdaysPage'
import CallingsPage from './pages/CallingsPage'
import ChangeAppointmentPage from './pages/ChangeAppointmentPage'
import FlashcardsPage from './pages/FlashcardsPage'
import HeGroupsPage from './pages/HeGroupsPage'
import HomePage from './pages/HomePage'
import { PrivacyPage, TermsPage } from './pages/LegalPages'
import InvitePage from './pages/InvitePage'
import NotFoundPage from './pages/NotFoundPage'
import PhotosPage from './pages/PhotosPage'
import SundayPage from './pages/SundayPage'
import WelcomePage from './pages/WelcomePage'

// These use drop-downs, which are a big download, so the rest of the site doesn't wait for them.
const TextsPage = lazyPage(() => import('./pages/TextsPage'))
const CalendarPage = lazyPage(() => import('./pages/CalendarPage'))
const DateNightPage = lazyPage(() => import('./pages/DateNightPage'))
const RidesPage = lazyPage(() => import('./pages/RidesPage'))
const RsvpPage = lazyPage(() => import('./pages/RsvpPage'))
const SurveyPage = lazyPage(() => import('./pages/SurveyPage'))

// Members never need the portal, so they don't download it.
const PortalPage = lazyPage(() => import('./pages/portal/PortalPage'))

// Only leaders get a link to it.
const PasswordLinkPage = lazyPage(() => import('./pages/PasswordLinkPage'))

// Shows every shared component. Left out of the real site.
const DesignPage = import.meta.env.DEV ? lazyPage(() => import('./pages/DesignPage')) : null

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/appt" element={<AppointmentsPage />} />
        <Route path="/appt/change" element={<ChangeAppointmentPage />} />
        <Route path="/b/:token" element={<InvitePage />} />
        <Route path="/sunday" element={<SundayPage />} />
        <Route path="/sacrament" element={<Navigate to="/sunday" replace />} />
        <Route path="/activities" element={<ActivitiesPage />} />
        <Route path="/birthdays" element={<BirthdaysPage />} />
        <Route path="/callings" element={<CallingsPage />} />
        <Route path="/survey" element={<SurveyPage />} />
        <Route path="/prayer" element={<SundayPage open="prayer" />} />
        <Route path="/datenight" element={<DateNightPage />} />
        <Route path="/photos" element={<PhotosPage />} />
        <Route path="/rideshare" element={<RidesPage />} />
        <Route path="/hegroups" element={<HeGroupsPage />} />
        <Route path="/flashcards" element={<FlashcardsPage />} />
        <Route path="/musical" element={<SundayPage open="musical" />} />
        <Route path="/rsvp" element={<RsvpPage />} />
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/texts" element={<TextsPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/password" element={<PasswordLinkPage />} />
        <Route path="/portal/:section?" element={<PortalPage />} />
        {DesignPage && <Route path="/design" element={<DesignPage />} />}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
