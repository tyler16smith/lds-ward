import { ListFilter } from 'lucide-react'
import { useState } from 'react'
import Calendar from '../components/calendar/Calendar'
import EventCard from '../components/EventCard'
import FollowCalendar from '../components/FollowCalendar'
import { SidePanel } from '../components/ui'
import { MultiSelect } from '../components/ui/dropdowns'
import { formatDate, type WardEvent } from '../lib/dates'
import { useApi } from '../lib/useApi'
import { useCalendarView } from '../lib/useCalendarView'

/** The ward's calendar, for looking only. Leaders change it in the portal. */
export default function CalendarPage() {
  const request = useApi('GET /api/events')
  const events = request.data ?? []
  const calendar = useCalendarView()
  const [orgs, setOrgs] = useState<string[]>([])
  const [open, setOpen] = useState<WardEvent | null>(null)

  const allOrgs = [...new Set(events.flatMap((e) => e.organization ?? []))].sort()
  const visible = orgs.length > 0 ? events.filter((e) => e.organization && orgs.includes(e.organization)) : events

  return (
    <Calendar
      calendar={calendar}
      request={request}
      events={visible}
      onOpen={setOpen}
      filter={
        <MultiSelect
          label="Show events from"
          hideLabel
          phoneIcon={ListFilter}
          allLabel="All organizations"
          options={allOrgs.map((org) => ({ value: org, label: org }))}
          value={orgs}
          onChange={setOrgs}
        />
      }
      action={<FollowCalendar />}
    >
      {open && (
        <SidePanel title={formatDate(open.date, { weekday: 'long', month: 'long' })} onClose={() => setOpen(null)}>
          <EventCard event={open} />
          <p className="mt-3 text-sm text-muted">All times are Mountain Time.</p>
        </SidePanel>
      )}
    </Calendar>
  )
}
