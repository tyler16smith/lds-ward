import { useState } from 'react'
import { can, presidencyOf, type Role } from '../../../shared/permissions.ts'
import { wardToday } from '../../../shared/time.ts'
import {
  Button,
  Checkbox,
  ConfirmButton,
  EmptyState,
  Form,
  List,
  ListItem,
  Load,
  PanelButton,
  Skeleton,
  SkeletonList,
  Spinner,
  Switch,
  TextArea,
  TextField,
} from '../../components/ui'
import { Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { formatDate, formatInstant, formatTime } from '../../lib/dates'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Data = Response<'GET /api/portal/schedules'>
type Leader = Data['leaders'][number]
type AppointmentType = Data['types'][number]
type Done = { onDone: () => void }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const span = (s: { starts: string | null; ends: string | null }) => `${formatTime(s.starts)} to ${formatTime(s.ends)}`

function summary({ hours, breakMinutes }: Leader) {
  if (hours.length === 0) return 'No weekly hours yet, so members only see extra hours.'
  const weekly = hours.map((h) => `${DAYS[h.weekday]}s ${span(h)}`)
  return [...weekly, breakMinutes > 0 && `${breakMinutes} minutes between appointments`].filter(Boolean).join(' · ')
}

function HoursForm({ leader, onDone }: { leader: Leader } & Done) {
  // Each row keeps its own number, so removing one doesn't mix up the others.
  const [rows, setRows] = useState(() =>
    (leader.hours.length > 0 ? leader.hours : [undefined]).map((hours, key) => ({ key, hours })),
  )
  return (
    <Form
      submitLabel="Save hours"
      onSave={async (form) => {
        const { text } = read(form)
        await api('PUT /api/portal/schedules/:id', {
          id: leader.id,
          body: {
            takesAppointments: true,
            breakMinutes: Number(text('breakMinutes')),
            hours: rows.map(({ key }) => ({
              weekday: Number(text(`weekday-${key}`)),
              starts: text(`starts-${key}`),
              ends: text(`ends-${key}`),
            })),
          },
        })
        onDone()
      }}
    >
      {rows.length === 0 && <p className="text-muted">No weekly hours. Members only see extra hours you add.</p>}
      {rows.map(({ key, hours }) => (
        <div key={key} className="grid grid-cols-2 items-end gap-3 border-b border-edge pb-4">
          <Select
            label="Day"
            name={`weekday-${key}`}
            options={DAYS.map((label, value) => ({ value, label }))}
            defaultValue={hours?.weekday}
          />
          <Button variant="secondary" className="justify-self-start" onClick={() => setRows(rows.filter((row) => row.key !== key))}>
            Remove
          </Button>
          <TextField label="From" name={`starts-${key}`} type="time" defaultValue={hours?.starts.slice(0, 5)} required />
          <TextField label="To" name={`ends-${key}`} type="time" defaultValue={hours?.ends.slice(0, 5)} required />
        </div>
      ))}
      <div>
        <Button
          variant="soft"
          onClick={() => setRows([...rows, { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, hours: undefined }])}
        >
          Add more hours
        </Button>
      </div>
      <Select
        label="Break between appointments"
        name="breakMinutes"
        hint="All times are Mountain Time."
        options={[0, 5, 10, 15].map((value) => ({ value, label: value === 0 ? 'None' : `${value} minutes` }))}
        defaultValue={leader.breakMinutes}
      />
    </Form>
  )
}

function DateChangeForm({ leader, onDone }: { leader: Leader } & Done) {
  return (
    <Form
      submitLabel="Save change"
      onSave={async (form) => {
        const { text, choice } = read(form)
        await api('POST /api/portal/schedules/:id/changes', {
          id: leader.id,
          body: {
            date: text('date'),
            kind: choice<'closed' | 'extra'>('kind'),
            starts: text('starts') || null,
            ends: text('ends') || null,
          },
        })
        onDone()
      }}
    >
      <TextField label="Date" name="date" type="date" min={wardToday()} required />
      <Select
        label="Change"
        name="kind"
        options={[
          { value: 'closed', label: 'Closed' },
          { value: 'extra', label: 'Extra hours' },
        ]}
      />
      <TextField label="From" name="starts" type="time" hint="For closed, leave both times blank to close the whole day." />
      <TextField label="To" name="ends" type="time" />
      <p className="text-sm text-muted">Appointments already booked that day stay booked.</p>
    </Form>
  )
}

function LeaderItem({ leader, reload }: { leader: Leader; reload: () => void }) {
  return (
    <ListItem
      title={`${leader.name}, ${leader.calling}`}
      detail={summary(leader)}
      edit={{
        label: 'Edit hours',
        title: `${leader.name}’s hours`,
        form: <HoursForm leader={leader} onDone={reload} />,
      }}
      actions={
        <>
          <PanelButton variant="ghost" label="Change a date" title={`Change a date for ${leader.name}`}>
            <DateChangeForm leader={leader} onDone={reload} />
          </PanelButton>
          <ConfirmButton
            label="Stop"
            title={`Stop taking appointments for ${leader.name}?`}
            detail="Their weekly hours are deleted and members can’t book them. Appointments already booked stay."
            confirmLabel="Stop appointments"
            onConfirm={async () => {
              await api('PUT /api/portal/schedules/:id', {
                id: leader.id,
                body: { takesAppointments: false, breakMinutes: leader.breakMinutes, hours: [] },
              })
              reload()
            }}
          />
        </>
      }
    >
      {leader.changes.length > 0 && (
        <ul className="mt-3 grid gap-1 text-sm">
          {leader.changes.map((change) => {
            const what = `${change.kind === 'closed' ? 'Closed' : 'Extra hours'}${change.starts ? ` ${span(change)}` : ' all day'}`
            return (
              <li key={change.id} className="flex flex-wrap items-center gap-x-3">
                <span>
                  <span className="font-semibold">{formatDate(change.date)}</span> {what}
                </span>
                <ConfirmButton
                  label="Delete"
                  title={`Delete “${formatDate(change.date)}: ${what}”?`}
                  detail="That day goes back to the usual weekly hours."
                  onConfirm={async () => {
                    await api('DELETE /api/portal/schedule-changes/:id', { id: change.id })
                    reload()
                  }}
                />
              </li>
            )
          })}
        </ul>
      )}
    </ListItem>
  )
}

function AddLeader({ leaders, role, onDone }: { leaders: Leader[]; role: Role } & Done) {
  if (leaders.length === 0) {
    return (
      <p>
        {presidencyOf(role)
          ? 'Everyone in your presidency already takes appointments. The bishopric can add others under Leaders and callings.'
          : 'Every leader already takes appointments. Add new leaders under Leaders and callings.'}
      </p>
    )
  }
  return (
    <Form
      submitLabel="Add to schedules"
      onSave={async (form) => {
        await api('PUT /api/portal/schedules/:id', {
          id: Number(read(form).text('leaderId')),
          body: { takesAppointments: true, breakMinutes: 0, hours: [] },
        })
        onDone()
      }}
    >
      <Select
        label="Leader"
        name="leaderId"
        hint={
          can(role, 'appointment_types')
            ? 'Set their hours next, then choose which appointment types they hold.'
            : 'Set their hours next. The bishopric or a secretary chooses which appointment types they hold.'
        }
        options={leaders.map((l) => ({ value: l.id, label: `${l.name}, ${l.calling}` }))}
      />
    </Form>
  )
}

function TypeForm({ type, leaders, onDone }: { type?: AppointmentType; leaders: Leader[] } & Done) {
  return (
    <Form
      submitLabel={type ? 'Save type' : 'Add type'}
      onSave={async (form) => {
        const { text, number, checked } = read(form)
        const body = {
          name: text('name'),
          description: text('description'),
          minutes: number('minutes') ?? 0,
          listed: checked('listed'),
          leaderIds: leaders.filter((l) => checked(`leader-${l.id}`)).map((l) => l.id),
        }
        if (type) await api('PUT /api/portal/appointment-types/:id', { id: type.id, body })
        else await api('POST /api/portal/appointment-types', { body })
        onDone()
      }}
    >
      <TextField label="Name" name="name" defaultValue={type?.name} required />
      <TextField
        label="Minutes"
        name="minutes"
        type="number"
        min={5}
        max={240}
        defaultValue={type?.minutes ?? 15}
        required
        hint="Appointments already booked keep their length."
      />
      <TextArea label="Description" name="description" defaultValue={type?.description ?? ''} />
      <fieldset>
        <legend className="mb-1 text-sm font-semibold">Who can hold it</legend>
        <p className="text-sm text-muted">Use a separate type for each presidency.</p>
        {leaders.map((l) => (
          <Checkbox
            key={l.id}
            label={`${l.name}, ${l.calling}`}
            name={`leader-${l.id}`}
            defaultChecked={type?.leaderIds.includes(l.id)}
          />
        ))}
      </fieldset>
      <Switch label="List it on the appointments page" name="listed" defaultChecked={type?.listed ?? true} />
    </Form>
  )
}

function Types({ types, leaders, mayEdit, reload }: { types: AppointmentType[]; leaders: Leader[]; mayEdit: boolean; reload: () => void }) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl">Appointment types</h2>
        {mayEdit && (
          <PanelButton variant="secondary" label="Add type">
            <TypeForm leaders={leaders} onDone={reload} />
          </PanelButton>
        )}
      </div>
      {!mayEdit && (
        <p className="mb-2 text-sm text-muted">
          {types.length === 0
            ? 'Your presidency doesn’t hold any yet, so members can’t book you. Ask the bishopric or a secretary to add one.'
            : 'The bishopric or a secretary can change these.'}
        </p>
      )}
      {types.length > 0 && <List>
        {types.map((type) => {
          const names = leaders.filter((l) => type.leaderIds.includes(l.id)).map((l) => l.name)
          return (
            <ListItem
              key={type.id}
              title={type.name}
              detail={[
                `${type.minutes} minutes`,
                names.length > 0 ? names.join(', ') : 'Nobody holds it yet, so it can’t be booked',
                !type.listed && `Not listed. Link: /appt?type=${type.slug}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              edit={
                mayEdit
                  ? { title: `Edit ${type.name}`, form: <TypeForm type={type} leaders={leaders} onDone={reload} /> }
                  : undefined
              }
            />
          )
        })}
      </List>}
    </section>
  )
}

export default function Schedules({ role }: { role: Role }) {
  const request = useApi('GET /api/portal/schedules')
  const { data, error, reload } = request
  return (
    <Section
      title="Schedules"
      intro="Members book from these hours, at least 12 hours and at most 28 days ahead."
      add={
        error
          ? undefined
          : {
              label: 'Add leader',
              form: data ? (
                  <AddLeader role={role} leaders={data.leaders.filter((l) => !l.takesAppointments)} onDone={reload} />
                ) : (
                  <Spinner className="min-h-40" />
                ),
            }
      }
    >
      <Load request={request} skeleton={<SkeletonList rows={3} actions={<Skeleton className="w-40" />} />}>
        {({ leaders, types, oldTimes }) => {
          const taking = leaders.filter((l) => l.takesAppointments)
          return (
            <>
              {oldTimes.length > 0 && (
                <section>
                  <h2 className="text-xl">Old open times to enter again</h2>
                  <p className="mb-2 text-sm text-muted">
                    We couldn’t tell which leader these belong to, so members can’t book them. Add them as extra hours, then
                    delete them here.
                  </p>
                  <List>
                    {oldTimes.map((old) => (
                      <ListItem
                        key={old.id}
                        title={formatInstant(old.startsAt)}
                        detail={old.leaderName}
                        actions={
                          <ConfirmButton
                            label="Delete"
                            title={`Delete ${old.leaderName}, ${formatInstant(old.startsAt)}?`}
                            onConfirm={async () => {
                              await api('DELETE /api/portal/old-times/:id', { id: old.id })
                              reload()
                            }}
                          />
                        }
                      />
                    ))}
                  </List>
                </section>
              )}
              {taking.length === 0 ? (
                <EmptyState>Nobody takes appointments yet. Add a leader to start.</EmptyState>
              ) : (
                <List>
                  {taking.map((leader) => (
                    <LeaderItem key={leader.id} leader={leader} reload={reload} />
                  ))}
                </List>
              )}
              <Types types={types} leaders={taking} mayEdit={can(role, 'appointment_types')} reload={reload} />
            </>
          )
        }}
      </Load>
    </Section>
  )
}
