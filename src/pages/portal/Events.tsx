import { Plus } from 'lucide-react'
import { useState } from 'react'
import { wardToday } from '../../../shared/time.ts'
import Calendar from '../../components/calendar/Calendar'
import { Button, Checkbox, ConfirmButton, Form, SidePanel, TextArea, TextField } from '../../components/ui'
import { usePanel } from '../../components/ui/panel'
import { SuggestField } from '../../components/ui/dropdowns'
import { api } from '../../lib/api'
import { slotTimes, toMinutes, toTime, type Slot } from '../../lib/calendarGrid'
import { formatDate, type WardEvent } from '../../lib/dates'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import { useCalendarView } from '../../lib/useCalendarView'

/** Start and end. Moving the start moves the end with it, so the event stays as long as it was. */
function TimeFields({ startTime, endTime }: Pick<WardEvent, 'startTime' | 'endTime'>) {
  const [start, setStart] = useState(startTime?.slice(0, 5) ?? '')
  const [end, setEnd] = useState(endTime?.slice(0, 5) ?? '')
  return (
    <>
      <TextField
        label="Start time"
        name="startTime"
        type="time"
        value={start}
        onChange={(e) => {
          const next = e.target.value
          if (start && end && next) setEnd(toTime(toMinutes(next) + Math.max(0, toMinutes(end) - toMinutes(start))))
          setStart(next)
        }}
      />
      <TextField label="End time" name="endTime" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
      <p className="col-span-full -mt-2 text-sm text-muted">Mountain Time. Leave the start blank to show “Time TBD”.</p>
    </>
  )
}

type EventBody = Omit<WardEvent, 'id'>

function EventForm({
  event,
  slot,
  organizations,
  onSave,
}: {
  event?: WardEvent
  /** Where a new event was drawn. */
  slot?: Slot
  /** Suggested while typing, so the same group isn't spelled two ways. */
  organizations: string[]
  onSave: (body: EventBody) => Promise<void>
}) {
  const when = event ?? (slot && slotTimes(slot))
  return (
    <Form
      className="grid grid-cols-2 gap-4"
      submitLabel={event ? 'Save event' : 'Add event'}
      onSave={(form) => {
        const { text, checked } = read(form)
        return onSave({
          date: text('date'),
          startTime: text('startTime') || null,
          endTime: text('endTime') || null,
          title: text('title'),
          location: text('location') || null,
          locationPrivate: checked('locationPrivate'),
          organization: text('organization') || null,
          description: text('description') || null,
        })
      }}
    >
      <TextField label="Title" name="title" defaultValue={event?.title} required className="col-span-full" />
      <TextField label="Date" name="date" type="date" defaultValue={when?.date} required className="col-span-full" />
      <TimeFields startTime={when?.startTime ?? null} endTime={when?.endTime ?? null} />
      <TextField label="Location" name="location" defaultValue={event?.location ?? ''} className="col-span-full" />
      <Checkbox
        label="This is a home or apartment. Hide it from the public site."
        name="locationPrivate"
        defaultChecked={event?.locationPrivate}
        className="col-span-full -mt-2"
      />
      <SuggestField
        label="Organization"
        name="organization"
        suggestions={organizations}
        defaultValue={event?.organization ?? ''}
        className="col-span-full"
      />
      <TextArea label="Description" name="description" defaultValue={event?.description ?? ''} className="col-span-full" />
    </Form>
  )
}

function DeleteEvent({ event, onDeleted }: { event: WardEvent; onDeleted: () => void }) {
  const panel = usePanel()
  return (
    <div className="mt-4 -ml-3">
      <ConfirmButton
        label="Delete event"
        confirmLabel="Delete"
        title={`Delete “${event.title}”?`}
        detail={`${formatDate(event.date)}. This can’t be undone.`}
        onConfirm={async () => {
          await api('DELETE /api/portal/events/:id', { id: event.id })
          onDeleted()
          panel?.close()
        }}
      />
    </div>
  )
}

export default function Events() {
  const request = useApi('GET /api/portal/events')
  const { reload } = request
  const today = wardToday()
  const calendar = useCalendarView()
  const { date, days } = calendar
  const [open, setOpen] = useState<{ event: WardEvent } | { slot: Slot } | null>(null)
  // Changes made here show at once, on top of what was loaded.
  const [edits, setEdits] = useState<Record<number, Partial<WardEvent>>>({})
  const [error, setError] = useState('')

  const events = (request.data ?? []).map((event) => ({ ...event, ...edits[event.id] }))
  const organizations = [...new Set(events.flatMap((e) => e.organization ?? []))].sort()

  async function move(event: WardEvent, slot: Slot) {
    const body = slotTimes(slot)
    setError('')
    setEdits((all) => ({ ...all, [event.id]: { ...all[event.id], ...body } }))
    try {
      await api('PUT /api/portal/events/:id', { id: event.id, body })
    } catch (err) {
      const { date: day, startTime, endTime } = event
      setEdits((all) => ({ ...all, [event.id]: { ...all[event.id], date: day, startTime, endTime } }))
      setError(`“${event.title}” wasn’t moved. ${err instanceof Error ? err.message : 'Please try again.'}`)
    }
  }

  const editing = open && 'event' in open ? open.event : undefined

  return (
    <Calendar
      calendar={calendar}
      request={request}
      events={events}
      draft={open && 'slot' in open ? open.slot : null}
      onDraw={(slot) => setOpen({ slot })}
      onMove={(event, slot) => void move(event, slot)}
      onOpen={(event) => setOpen({ event })}
      error={error}
      action={
        <Button onClick={() => setOpen({ slot: { date: days.includes(today) ? today : date, start: null, end: null } })}>
          <Plus aria-hidden className="size-4" />
          <span className="max-md:sr-only">Add event</span>
        </Button>
      }
    >
      {open && (
        <SidePanel title={editing ? 'Edit event' : 'New event'} onClose={() => setOpen(null)}>
          <EventForm
            event={editing}
            slot={'slot' in open ? open.slot : undefined}
            organizations={organizations}
            onSave={async (body) => {
              if (editing) {
                await api('PUT /api/portal/events/:id', { id: editing.id, body })
                setEdits((all) => ({ ...all, [editing.id]: body }))
              } else {
                await api('POST /api/portal/events', { body })
                reload()
              }
            }}
          />
          {editing && <DeleteEvent event={editing} onDeleted={reload} />}
        </SidePanel>
      )}
    </Calendar>
  )
}
