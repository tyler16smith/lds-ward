import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { presidencyOf, type Role } from '../../../shared/permissions.ts'
import { addDays, wardDate, wardInstant, wardTime, wardToday, weekday } from '../../../shared/time.ts'
import { Button, Checkbox, ConfirmButton, EmptyState, Form, List, ListItem, Load, Notice, Skeleton, SkeletonList, Spinner, TextField } from '../../components/ui'
import { Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { formatClock, formatDate, formatInstant } from '../../lib/dates'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Data = Response<'GET /api/portal/appointments'>
type Booking = Data['bookings'][number]

const leaderOptions = (leaders: Data['leaders']) => leaders.map((l) => ({ value: l.id, label: `${l.name}, ${l.calling}` }))

// The pickers have no time zone. Read them as Mountain Time wherever this browser is.
const readTime = (text: (name: string) => string) => wardInstant(text('date'), text('start')).toISOString()

const getsTexts = (booking: Booking, data: Data) => data.texts && booking.textsOk

/** Who and when, with a warning if that leader's own calendar says they're busy. */
function WhenFields({ data, minutes, leaderId, startsAt, hint }: { data: Data; minutes: number; leaderId?: number | null; startsAt?: string | null; hint: string }) {
  const old = startsAt ? new Date(startsAt) : null
  const [who, setWho] = useState(String(leaderId ?? data.leaders[0]?.id ?? ''))
  const [date, setDate] = useState(old ? wardDate(old) : '')
  const [start, setStart] = useState(old ? wardTime(old) : '')
  const from = date && start ? wardInstant(date, start).getTime() : null
  const isBusy =
    from !== null &&
    data.away.some(
      (b) => b.leaderId === Number(who) && from < Date.parse(b.endsAt) && from + minutes * 60_000 > Date.parse(b.startsAt),
    )
  return (
    <>
      <Select label="With" name="leaderId" options={leaderOptions(data.leaders)} value={who} onChange={setWho} />
      <TextField label="Date" name="date" type="date" min={wardToday()} value={date} onChange={(e) => setDate(e.target.value)} required />
      <TextField label="Starts" name="start" type="time" value={start} onChange={(e) => setStart(e.target.value)} required hint={hint} />
      <div aria-live="polite" className={isBusy ? '' : 'sr-only'}>
        {isBusy && (
          <Notice>
            {data.leaders.find((l) => l.id === Number(who))?.name}’s own calendar shows them busy then. You can still use this
            time, but check with them first.
          </Notice>
        )}
      </div>
    </>
  )
}

function BookForm({ data, onDone }: { data: Data; onDone: () => void }) {
  const [typeId, setTypeId] = useState(String(data.types[0]?.id ?? ''))
  if (data.leaders.length === 0) return <p>Nobody takes appointments yet. Set a leader’s hours under Schedules first.</p>
  if (data.types.length === 0) {
    return <p>There are no appointment types to book yet. The bishopric or a secretary can add one under Schedules.</p>
  }
  return (
    <Form
      submitLabel="Book appointment"
      busyLabel="Booking…"
      onSave={async (form) => {
        const { text, checked } = read(form)
        await api('POST /api/portal/appointments', {
          body: {
            typeId: Number(text('typeId')),
            leaderId: Number(text('leaderId')),
            startsAt: readTime(text),
            name: text('name'),
            phone: text('phone'),
            email: text('email'),
            textsOk: checked('textsOk'),
          },
        })
        onDone()
      }}
    >
      <Select
        label="Type"
        name="typeId"
        options={data.types.map((t) => ({ value: t.id, label: `${t.name}, ${t.minutes} min` }))}
        value={typeId}
        onChange={setTypeId}
      />
      <WhenFields
        data={data}
        minutes={data.types.find((t) => t.id === Number(typeId))?.minutes ?? 30}
        hint="Mountain Time. It can be outside their usual hours."
      />
      <TextField label="Member’s name" name="name" autoComplete="off" required />
      <TextField label="Phone" name="phone" type="tel" autoComplete="off" required />
      <TextField label="Email" name="email" type="email" autoComplete="off" />
      {data.texts && (
        <div>
          <Checkbox label="Text them a confirmation and reminders" name="textsOk" />
          <p className="text-sm text-muted">Check this only if they said yes to texts about this appointment.</p>
        </div>
      )}
    </Form>
  )
}

function MoveForm({ booking, data, onDone }: { booking: Booking; data: Data; onDone: () => void }) {
  const length = booking.startsAt && booking.endsAt ? Date.parse(booking.endsAt) - Date.parse(booking.startsAt) : 0
  return (
    <Form
      submitLabel="Move appointment"
      busyLabel="Moving…"
      onSave={async (form) => {
        const { text, checked } = read(form)
        await api('PUT /api/portal/appointments/:id', {
          id: booking.id,
          body: { leaderId: Number(text('leaderId')), startsAt: readTime(text), notify: checked('notify') },
        })
        onDone()
      }}
    >
      <WhenFields
        data={data}
        minutes={length > 0 ? length / 60_000 : 30}
        leaderId={booking.leaderId}
        startsAt={booking.startsAt}
        hint="Mountain Time"
      />
      {getsTexts(booking, data) ? (
        <Checkbox label={`Text ${booking.name} the new time`} name="notify" defaultChecked />
      ) : (
        <p className="text-sm text-muted">{booking.name} doesn’t get texts, so contact them yourself.</p>
      )}
    </Form>
  )
}

function BookingItem({ booking: b, data, reload }: { booking: Booking; data: Data; reload: () => void }) {
  const cancelled = b.status === 'cancelled'
  const texts = getsTexts(b, data)
  const note = b.notes ?? (b.hasNotes ? 'They left a note for the leader. Only the bishopric can read it.' : null)
  return (
    <ListItem
      title={`${b.startsAt ? formatInstant(b.startsAt) : 'Time unknown'} · ${b.name}`}
      detail={[b.typeName, b.leaderName, b.phone, b.email, texts && 'Gets texts'].filter(Boolean).join(' · ')}
      edit={
        cancelled || data.leaders.length === 0
          ? undefined
          : {
              label: 'Move',
              title: `Move ${b.name}’s appointment`,
              form: <MoveForm booking={b} data={data} onDone={reload} />,
            }
      }
      actions={
        !cancelled && (
          <ConfirmButton
            label="Cancel"
            title={`Cancel ${b.name}’s appointment?`}
            detail={`This opens the time again and deletes any note.${texts ? '' : ' They don’t get texts, so contact them yourself.'}`}
            option={texts ? 'Text them that it’s cancelled' : undefined}
            confirmLabel="Cancel appointment"
            onConfirm={async (notify) => {
              await api('DELETE /api/portal/appointments/:id', { id: b.id, query: { notify: notify ? 'yes' : 'no' } })
              reload()
            }}
          />
        )
      }
    >
      {b.reminderStuck && (
        <p className="mt-2 text-sm text-danger">
          A reminder for the old time may still go out. We’ll keep trying to stop it.
        </p>
      )}
      {note && <p className="mt-2 text-sm whitespace-pre-line">{note}</p>}
    </ListItem>
  )
}

function Group({ title, intro, rows, data, reload }: { title: string; intro?: string; rows: Booking[]; data: Data; reload: () => void }) {
  if (rows.length === 0) return null
  return (
    <section>
      <h2 className="text-xl">{title}</h2>
      {intro && <p className="text-sm text-muted">{intro}</p>}
      <div className="mt-2">
        <List>
          {rows.map((b) => (
            <BookingItem key={b.id} booking={b} data={data} reload={reload} />
          ))}
        </List>
      </div>
    </section>
  )
}

/** One week with a column for each leader. Picking an appointment shows its details below. */
function Week({ data, reload }: { data: Data; reload: () => void }) {
  const today = wardToday()
  const thisWeek = addDays(today, -weekday(today))
  const [sunday, setSunday] = useState(thisWeek)
  const [openId, setOpenId] = useState<number | null>(null)

  const days = Array.from({ length: 7 }, (_, i) => addDays(sunday, i))
  const inWeek = data.bookings.filter(
    (b) => b.status === 'booked' && b.startsAt && days.includes(wardDate(new Date(b.startsAt))),
  )
  // A leader who stopped taking appointments, or was deleted, still shows if they have one this week.
  const known = new Set(data.leaders.map((l) => l.id))
  const others = inWeek.filter((b) => !b.leaderId || !known.has(b.leaderId))
  const columns = [
    ...data.leaders.map((l) => ({ key: l.id, name: l.name, rows: inWeek.filter((b) => b.leaderId === l.id) })),
    ...(others.length > 0 ? [{ key: 0, name: 'Other', rows: others }] : []),
  ]
  const selected = inWeek.find((b) => b.id === openId)

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-xl">
          {formatDate(sunday, { weekday: undefined })} to {formatDate(days[6], { weekday: undefined, year: 'numeric' })}
        </h2>
        <Button variant="secondary" disabled={sunday === thisWeek} onClick={() => setSunday(thisWeek)}>
          This week
        </Button>
        <Button variant="icon" aria-label="Previous week" onClick={() => setSunday(addDays(sunday, -7))}>
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
        <Button variant="icon" aria-label="Next week" onClick={() => setSunday(addDays(sunday, 7))}>
          <ChevronRight aria-hidden className="size-5" />
        </Button>
      </div>
      <div className="overflow-x-auto rounded-card border border-edge bg-white shadow-xs">
        <table className="w-full table-fixed text-left">
          <thead>
            <tr className="border-b border-edge">
              <th scope="col" className="w-32 px-4 py-3">
                <span className="sr-only">Day</span>
              </th>
              {columns.map((column) => (
                <th key={column.key} scope="col" className="px-3 py-3 font-semibold">
                  {column.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-edge">
            {days.map((day) => (
              <tr key={day} className={day === today ? 'bg-subtle' : ''}>
                <th scope="row" className="px-4 py-3 align-top text-sm font-semibold">
                  {formatDate(day)}
                </th>
                {columns.map((column) => (
                  <td key={column.key} className="px-3 py-2 align-top">
                    <div className="grid gap-1.5">
                      {column.rows
                        .filter((b) => b.startsAt && wardDate(new Date(b.startsAt)) === day)
                        .map((b) => (
                          <Button
                            key={b.id}
                            variant="chip"
                            className="text-left"
                            aria-pressed={b.id === openId}
                            onClick={() => setOpenId(b.id === openId ? null : b.id)}
                          >
                            <span className="font-semibold">{b.startsAt && formatClock(b.startsAt)}</span> {b.name}
                          </Button>
                        ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3" aria-live="polite">
        {selected ? (
          <List>
            <BookingItem key={selected.id} booking={selected} data={data} reload={reload} />
          </List>
        ) : (
          <p className="text-sm text-muted">
            {inWeek.length === 0 ? 'Nothing is booked this week.' : 'Choose an appointment to see its details, move it or cancel it.'}
          </p>
        )}
      </div>
    </section>
  )
}

function WeekSkeleton() {
  return (
    <>
      <section className="hidden md:block">
        <div className="mb-3 flex items-center gap-3">
          <h2 className="mr-auto text-xl">
            <Skeleton className="w-52" />
          </h2>
          <Button variant="secondary" disabled>
            This week
          </Button>
          <Button variant="icon" aria-label="Previous week" disabled>
            <ChevronLeft aria-hidden className="size-5" />
          </Button>
          <Button variant="icon" aria-label="Next week" disabled>
            <ChevronRight aria-hidden className="size-5" />
          </Button>
        </div>
        <div className="divide-y divide-edge rounded-card border border-edge bg-white shadow-xs">
          {['Leaders', ...Array.from({ length: 7 }, (_, i) => `Day ${i}`)].map((row) => (
            <div key={row} className="px-4 py-3">
              <Skeleton className={row === 'Leaders' ? 'w-full' : 'w-20'} />
            </div>
          ))}
        </div>
      </section>
      <section className="md:hidden">
        <h2 className="mb-2 text-xl">Booked</h2>
        <SkeletonList rows={4} actions={<Skeleton className="w-24" />} />
      </section>
    </>
  )
}

export default function Appointments({ role }: { role: Role }) {
  const request = useApi('GET /api/portal/appointments')
  const { data, error, reload } = request
  const [now] = useState(() => new Date().toISOString())
  return (
    <Section
      title="Appointments"
      intro={
        presidencyOf(role)
          ? 'Appointments with your presidency. The bishopric and executive secretaries can see them too. Members pick from the hours under Schedules.'
          : 'Only the bishopric and executive secretaries see every appointment. Presidencies see their own. Members pick from the hours under Schedules.'
      }
      add={
        error
          ? undefined
          : {
              label: 'Book for someone',
              form: data ? <BookForm data={data} onDone={reload} /> : <Spinner className="min-h-40" />,
            }
      }
    >
      <Load request={request} skeleton={<WeekSkeleton />}>
        {(loaded) => {
          const booked = loaded.bookings.filter((b) => b.status === 'booked')
          const ahead = (b: Booking) => !b.startsAt || b.startsAt >= now
          const shared = { data: loaded, reload }
          return (
            <>
              {loaded.disconnected.length > 0 && (
                <Notice tone="error">
                  Google Calendar is disconnected for {loaded.disconnected.join(' and ')}. New appointments aren’t reaching
                  their calendar, and new plans don’t block bookings. They can fix it under Your calendar.
                </Notice>
              )}
              <Group
                {...shared}
                title="Needs a leader"
                intro="These aren’t tied to one leader’s schedule, so the site can’t keep the time free. Move each one to fix it."
                rows={booked.filter((b) => !b.leaderId && ahead(b))}
              />
              <div className="hidden md:block">
                <Week {...shared} />
              </div>
              <div className="grid gap-6 md:hidden">
                {booked.length === 0 && <EmptyState>Nobody has booked a time yet.</EmptyState>}
                <Group {...shared} title="Booked" rows={booked.filter((b) => b.leaderId && ahead(b))} />
                <Group {...shared} title="Past" rows={booked.filter((b) => !ahead(b)).reverse()} />
              </div>
              <Group
                {...shared}
                title="Cancelled"
                intro="Upcoming times that someone cancelled. They’re open again."
                rows={loaded.bookings.filter((b) => b.status === 'cancelled' && ahead(b))}
              />
            </>
          )
        }}
      </Load>
    </Section>
  )
}
