import { ListFilter } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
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
  // A text can link to one event, or one day.
  const [params, setParams] = useSearchParams()
  const linked = events.find((e) => String(e.id) === params.get('event'))
  const day = params.get('date') ?? ''
  const calendar = useCalendarView(/^\d{4}-\d\d-\d\d$/.test(day) ? day : undefined)
  const [orgs, setOrgs] = useState<string[]>([])
  const [chosen, setOpen] = useState<WardEvent | null>(null)
  const open = chosen ?? linked ?? null
  function close() {
    setOpen(null)
    if (!linked) return
    calendar.setDate(linked.date)
    setParams({}, { replace: true })
  }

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
        <SidePanel title={formatDate(open.date, { weekday: 'long', month: 'long' })} onClose={close}>
          <EventCard event={open} />
          <p className="mt-3 text-sm text-muted">All times are Mountain Time.</p>
        </SidePanel>
      )}
    </Calendar>
  )
}
