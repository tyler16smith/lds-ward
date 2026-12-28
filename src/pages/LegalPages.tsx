import WardName from '../components/WardName'
import { ArrowLink, Page } from '../components/ui'
import { DISCLAIMER, useSiteRequest } from '../lib/site'

/** Whether to explain texts. Only a ward that we know can't send any leaves that out. */
const useTexting = () => useSiteRequest().data?.texting !== false

export function TermsPage() {
  const texting = useTexting()
  return (
    <Page title="Terms of Use">
      <div className="grid gap-4">
        <p>
          This ward site shares a calendar, appointments, callings, surveys, and activity tools for the{' '}
          <WardName />. Portal accounts are for ward leaders. Public submissions may be reviewed before they appear.
        </p>
        <p>{DISCLAIMER}</p>
        <p>Tyler Smith runs this site{texting && ' and its text messages'} for the ward.</p>
        {texting && (
          <>
        <h2 className="text-2xl">Text messages</h2>
        <p>
          If you agree to texts, the <WardName /> may text you about appointments, interviews and ward
          activities. If you agree when booking an appointment, we only text you about that appointment. You never have
          to agree to use this site or book an appointment.
        </p>
        <p>
          Message frequency varies. Message and data rates may apply. Reply STOP to any text to stop getting them, or
          HELP for help. Carriers aren’t responsible for late or undelivered texts. For questions, contact a ward
          leader.
        </p>
          </>
        )}
        <div className="-ml-3 flex flex-wrap">
          <ArrowLink to="/callings">Ward leaders</ArrowLink>
          <ArrowLink to="/privacy">Privacy policy</ArrowLink>
        </div>
      </div>
    </Page>
  )
}

export function PrivacyPage() {
  const texting = useTexting()
  return (
    <Page title="Privacy Policy">
      <div className="grid gap-4">
        <p>
          We collect what we need to run the ward site: leader contact details, appointment bookings, survey answers,
          photos, prayer list names, and similar submissions. We do not sell personal information.
        </p>
        <p>Tyler Smith runs this site{texting && ' and its text messages'} for the ward.</p>
        <h2 className="text-2xl">What anyone can see</h2>
        <p>
          The calendar, callings, home evening group names, announcements, approved gallery photos, and the date nights
          and rides people post. Leaders’ phone numbers and emails appear only if they are marked to be shown.
        </p>
        <h2 className="text-2xl">What only ward leaders can see</h2>
        <p>
          Survey answers and photos, birthdays, member contact details, apartments, the prayer list, RSVPs, and the names
          of people who join a date night or ride. Appointment bookings are limited to the bishopric and
          executive secretaries, and only the bishopric can read the notes people write. Elders Quorum and Relief Society
          presidencies can see bookings with their own presidency, and the names of members in their organization.
        </p>
        <p>
          Tyler Smith can also open the ward’s portal, to run the site and help leaders. The portal doesn’t show Tyler the
          notes people write, unless the ward has made Tyler part of its bishopric there.
        </p>
        {texting && (
          <>
        <h2 className="text-2xl">Text messages</h2>
        <p>
          We only text people who agreed to it, on the ward survey, when booking an appointment, or by telling a ward
          leader. If you text us first, we may answer. We save when and how you agreed. To stop, reply STOP to any text
          or tell a ward leader.
        </p>
        <p>
          A company called Bird carries the texts for us. The bishopric and executive secretaries can read them, and
          a presidency can read texts to and from it, so please don’t text private details. Bird keeps pictures and videos you text us for 30 days, and the same
          leaders can open them here until then. We delete texts after 12 months. Your number is used for ward messages and
          is never sold or shared for marketing.
        </p>
        <p>
          Leaders can choose to get a text when someone replies. It says who replied, and not what they said. We save
          their number for that until they turn it off.
        </p>
        <p>
          A booking link we text you is yours alone. Anyone you pass it to can see your first name and what the
          appointment is for, and could book it for you. It stops working after 60 days.
        </p>
          </>
        )}
        <h2 className="text-2xl">Signing in with Google</h2>
        <p>Ward leaders can sign in with Google instead of a password. We ask Google only for the account’s email.</p>
        <h2 className="text-2xl">Leaders’ calendars</h2>
        <p>
          Ward leaders can choose to connect Google Calendar or subscribe with a private link. Their calendar shows “Ward
          appointment” and the time, never who it’s with or why. From Google we read the account’s email and when it’s
          busy, never what is planned, and use it only to keep members from booking those times. Leaders can disconnect at
          any time, which deletes what we saved from Google.
        </p>
        <h2 className="text-2xl">Cookies and abuse protection</h2>
        <p>
          The site sets one cookie, which keeps ward leaders signed in, and another for a few minutes while a leader
          signs in with Google or connects Google Calendar. To stop spam and password guessing, it briefly
          counts requests using a scrambled form of the sender’s network address.
        </p>
        <p>Contact ward leadership to correct or remove your information.</p>
      </div>
    </Page>
  )
}
