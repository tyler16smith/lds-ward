import { APP_NAME, DISCLAIMER, RUN_BY, SUPPORT_EMAIL } from '../../shared/about.ts'
import { NUMBER_GROUPS, NUMBER_LABELS, WHO_READS } from '../../shared/texting.ts'
import WardName from '../components/WardName'
import { ArrowLink, Page } from '../components/ui'

export function TermsPage() {
  return (
    <Page title="Terms of Use">
      <div className="grid gap-4">
        <p>
          This ward site shares a calendar, appointments, callings, surveys, and activity tools for the{' '}
          <WardName />. Portal accounts are for ward leaders. Public submissions may be reviewed before they appear.
        </p>
        <p>{DISCLAIMER}</p>
        <p>{RUN_BY} runs this site and its text messages for the ward.</p>
        {/* Shown even where texting is off, because carriers read this before we can turn it on. */}
        <h2 className="text-2xl">Text messages</h2>
        <p>
          The {APP_NAME} sends texts for wards that use this site. Ward leaders write and send some of them. Others, like
          appointment reminders, are automatic. They’re about appointments, ministering, service, activities, teaching,
          announcements and schedule changes. They never advertise, sell or ask for money.
        </p>
        <p>
          You only get texts if you sign up yourself on the Texts page, with a code sent to your phone. You must be 18 or
          older. You never have to sign up to use this site or book an appointment.
        </p>
        <p>
          They come from four numbers: {NUMBER_GROUPS.map((g) => NUMBER_LABELS[g]).join(', ')}. Message frequency varies.
          Message and data rates may apply. Reply STOP to a number to stop its texts, START to get them again, HELP for
          help, or SETTINGS to choose what you get. Carriers aren’t responsible for late or undelivered texts.
        </p>
        <p>{SUPPORT_EMAIL ? `For questions, email ${SUPPORT_EMAIL} or contact a ward leader.` : 'For questions, contact a ward leader.'}</p>
        <div className="-ml-3 flex flex-wrap">
          <ArrowLink to="/texts">Texts</ArrowLink>
          <ArrowLink to="/callings">Ward leaders</ArrowLink>
          <ArrowLink to="/privacy">Privacy policy</ArrowLink>
        </div>
      </div>
    </Page>
  )
}

export function PrivacyPage() {
  return (
    <Page title="Privacy Policy">
      <div className="grid gap-4">
        <p>
          We collect what we need to run the ward site: leader contact details, appointment bookings, survey answers,
          photos, prayer list names, and similar submissions. We do not sell personal information.
        </p>
        <p>{RUN_BY} runs this site and its text messages for the ward.</p>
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
        <h2 className="text-2xl">Text messages</h2>
        <p>
          We only text people who signed up on the Texts page and entered a code we sent to their phone. No leader can sign
          you up. We save your number, when you agreed, the words you agreed to and what you chose. To stop, reply STOP to
          a number, or use the Texts page. We keep a record of numbers that replied STOP, so we don’t text them again.
        </p>
        <p>
          {WHO_READS} A company called Bird carries the texts for us. It keeps pictures and videos you text us for 30 days,
          and the same leaders can open them here until then. We delete texts after 12 months.
        </p>
        <p>
          You can report a text on the Texts page. {RUN_BY} sees that text, who sent it and what you write, and your ward’s
          leaders don’t. We delete reports after 12 months.
        </p>
        <p>
          Your number and your agreement to get texts are only used for ward messages. They’re never sold, or shared with
          anyone for marketing.
        </p>
        <p>
          If you’re signed up in more than one ward, we may text you to ask which one your message is for. We keep that
          message for up to a day while we wait. If your phone isn’t signed up, we don’t keep what you text us.
        </p>
        <p>
          Leaders can choose to get a text when someone replies. It says who replied, and not what they said. We save
          their number for that until they turn it off.
        </p>
        <p>
          A booking link we text you is yours alone. Anyone you pass it to can see your first name and what the
          appointment is for, and could book it for you. It stops working after 60 days.
        </p>
        <h2 className="text-2xl">Signing in with Google</h2>
        <p>Ward leaders can sign in with Google instead of a password. We ask Google only for the account’s email.</p>
        <h2 className="text-2xl">Email</h2>
        <p>
          We only email ward leaders, about their own account: an invite, or a link to choose a password. A company called
          Resend carries the emails for us.
        </p>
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
          signs in with Google or connects Google Calendar. If you enter a code on the Texts page, one more remembers your
          phone there for 30 days. To stop spam and password guessing, it briefly
          counts requests using a scrambled form of the sender’s network address.
        </p>
        <p>Contact ward leadership to correct or remove your information.</p>
      </div>
    </Page>
  )
}
