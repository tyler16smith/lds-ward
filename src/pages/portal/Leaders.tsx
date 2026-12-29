import { useState } from 'react'
import { AREA_LABELS, AREAS, isVacant, USUAL_CALLINGS, type Area } from '../../../shared/callings.ts'
import { can, ROLE_LABELS, type Role } from '../../../shared/permissions.ts'
import { ORGANIZATIONS, type Organization } from '../../../shared/texting.ts'
import {
  Badge,
  Button,
  ConfirmButton,
  EmptyState,
  Form,
  List,
  ListItem,
  Load,
  Skeleton,
  SkeletonList,
  Switch,
  TextArea,
  TextField,
} from '../../components/ui'
import { Combobox, Select, SuggestField } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { formatDate } from '../../lib/dates'
import { read } from '../../lib/forms'
import { useApi } from '../../lib/useApi'
import { Filter } from './Filter'
import Section from './Section'

type Calling = Response<'GET /api/portal/leaders'>[number]
type Member = Response<'GET /api/portal/members'>[number]

// Choices for who holds a calling, besides a member's id.
const NOBODY = 'nobody'
const TYPED = 'typed'

const choices = (members: Member[]) =>
  members.map((m) => ({ value: String(m.id), label: m.name, detail: m.callings.join(', ') || undefined }))

/** Asked only while a calling is vacant. After that, someone has to be released first. */
function WhoField({ who, onChange, members }: { who: string; onChange: (who: string) => void; members: Member[] }) {
  return (
    <>
      <Combobox
        label="Who holds it"
        value={who}
        onChange={(value) => onChange(value || NOBODY)}
        groups={[
          { items: [{ value: NOBODY, label: 'Vacant' }, { value: TYPED, label: 'Someone who isn’t on the member list' }] },
          { title: 'Members', items: choices(members) },
        ]}
      />
      {who === TYPED && <TextField label="Name" name="name" required />}
    </>
  )
}

/** For a calling someone already holds. Links a typed name to a member, or undoes that. */
function HolderFields({ calling, link, onLink, members }: { calling: Calling; link: string; onLink: (link: string) => void; members: Member[] }) {
  const linked = members.filter((m) => calling.memberId === null || m.id === calling.memberId)
  return (
    <>
      {link === '' && calling.memberId === null ? (
        <TextField
          label="Name"
          name="name"
          defaultValue={calling.name}
          required
          hint="Only for fixing the spelling. If it’s someone new, release this person first."
        />
      ) : null}
      <Combobox
        label="On the member list as"
        value={link || NOBODY}
        onChange={(value) => onLink(value === NOBODY ? '' : value)}
        hint={
          calling.memberId === null
            ? 'Choose them if they’re a member, so this shows on their record.'
            : 'To give this calling to someone else, release them first.'
        }
        groups={[{ items: [{ value: NOBODY, label: 'Not on the member list' }] }, { title: 'Members', items: choices(linked) }]}
      />
    </>
  )
}

function CallingForm({ calling, members, role, onDone }: { calling?: Calling; members: Member[]; role: Role; onDone: () => void }) {
  const wasVacant = !calling || isVacant(calling)
  const [area, setArea] = useState<Area>(calling?.area ?? 'other')
  const [who, setWho] = useState(NOBODY)
  const [link, setLink] = useState(calling?.memberId ? String(calling.memberId) : '')
  const [listed, setListed] = useState(calling?.listed ?? false)
  const mayChoosePresidency = can(role, 'accounts')
  const vacant = wasVacant && who === NOBODY
  // For someone new to the calling, start from what the member list has.
  const chosen = wasVacant ? members.find((m) => String(m.id) === who) : undefined

  return (
    <Form
      submitLabel={calling ? 'Save calling' : 'Add calling'}
      onSave={async (form) => {
        const { text, number, checked, choice } = read(form)
        const holder = wasVacant
          ? who === NOBODY
            ? {}
            : who === TYPED
              ? { name: text('name') }
              : { memberId: Number(who) }
          : link
            ? { memberId: Number(link) }
            : calling.memberId === null
              ? { name: text('name') }
              : { memberId: null }
        const body = {
          ...holder,
          calling: text('calling'),
          area,
          listed,
          ...(!vacant && { since: text('since') }),
          ...(listed && {
            featured: checked('featured'),
            sortOrder: number('sortOrder') ?? undefined,
            ...(!vacant && {
              phone: text('phone'),
              email: text('email'),
              bio: text('bio'),
              contactPublic: checked('contactPublic'),
            }),
            ...(mayChoosePresidency && { organization: choice<Organization | ''>('organization') }),
          }),
        }
        if (calling) await api('PUT /api/portal/leaders/:id', { id: calling.id, body })
        else await api('POST /api/portal/leaders', { body })
        onDone()
      }}
    >
      <Select
        label="Area"
        value={area}
        onChange={(value) => setArea(value as Area)}
        options={AREAS.map((value) => ({ value, label: AREA_LABELS[value] }))}
      />
      <SuggestField label="Calling" name="calling" suggestions={USUAL_CALLINGS[area]} defaultValue={calling?.calling} required />
      {wasVacant ? (
        <WhoField who={who} onChange={setWho} members={members} />
      ) : (
        <HolderFields calling={calling} link={link} onLink={setLink} members={members} />
      )}
      {!vacant && <TextField label="Sustained on" name="since" type="date" defaultValue={calling?.since ?? ''} />}
      <Switch label="Show on the Ward leaders page" checked={listed} onChange={(e) => setListed(e.target.checked)} />
      {listed && (
        <>
          <Switch label="Show on the home page" name="featured" defaultChecked={calling?.featured} />
          {!vacant && (
            // Starts over for each person, so nobody is shown with someone else’s number.
            <div key={who} className="grid gap-4">
              <TextField label="Phone" name="phone" type="tel" defaultValue={calling?.phone ?? chosen?.phone ?? ''} />
              <TextField label="Email" name="email" type="email" defaultValue={calling?.email ?? chosen?.email ?? ''} />
              <Switch label="Show phone and email to anyone" name="contactPublic" defaultChecked={calling?.contactPublic} />
              <TextArea label="Bio" name="bio" defaultValue={calling?.bio ?? ''} />
            </div>
          )}
          <TextField
            label="Position"
            name="sortOrder"
            type="number"
            defaultValue={calling?.sortOrder ?? ''}
            hint={calling ? 'Lower numbers come first.' : 'Lower numbers come first. Leave it blank to go last.'}
          />
          {mayChoosePresidency && (
            <Select
              label="Presidency"
              name="organization"
              options={[{ value: '', label: 'None' }, ...ORGANIZATIONS.map((value) => ({ value, label: ROLE_LABELS[value] }))]}
              defaultValue={calling?.organization ?? ''}
              hint="Portal accounts for this presidency can see and change this leader’s appointments and hours."
            />
          )}
        </>
      )}
    </Form>
  )
}

function CallingItem({ calling, members, role, reload }: { calling: Calling; members: Member[]; role: Role; reload: () => void }) {
  const vacant = isVacant(calling)
  const form = <CallingForm calling={calling} members={members} role={role} onDone={reload} />
  const isLeader = calling.listed || calling.takesAppointments || calling.organization !== null
  return (
    <ListItem
      title={calling.calling}
      detail={
        <>
          <span className="block text-base text-ink">{vacant ? <Badge>Vacant</Badge> : calling.name}</span>
          <span className="block">
            {[
              calling.since && `Since ${formatDate(calling.since, { weekday: undefined, year: 'numeric' })}`,
              calling.listed && 'On the Ward leaders page',
              calling.listed && calling.featured && 'On the home page',
              calling.listed && (calling.phone || calling.email) && (calling.contactPublic ? 'Contact is public' : 'Contact is private'),
              calling.organization && ROLE_LABELS[calling.organization],
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </>
      }
      edit={vacant ? { label: 'Fill', title: `Fill ${calling.calling}`, form } : { title: `Edit ${calling.calling}`, form }}
      actions={
        vacant ? (
          <ConfirmButton
            label="Delete"
            title={`Delete ${calling.calling}?`}
            detail="Removes the calling from the list. To keep it for the next person, leave it vacant."
            onConfirm={async () => {
              await api('DELETE /api/portal/leaders/:id', { id: calling.id })
              reload()
            }}
          />
        ) : (
          <ConfirmButton
            label="Release"
            title={`Release ${calling.name} as ${calling.calling}?`}
            detail={
              isLeader
                ? 'The calling stays on the list as vacant. Their hours, bio and contact details here are deleted. If their portal account is linked to this calling, they’re signed out and can’t sign in again. If it isn’t, the bishopric needs to remove it under Portal accounts.'
                : 'The calling stays on the list as vacant.'
            }
            cancelLabel="Cancel"
            onConfirm={async () => {
              await api('POST /api/portal/leaders/:id/release', { id: calling.id })
              reload()
            }}
          />
        )
      }
    />
  )
}

type Show = 'all' | 'vacant' | 'public'
const shows = (calling: Calling, show: Show) =>
  show === 'all' || (show === 'vacant' ? isVacant(calling) : calling.listed)

function Callings({
  callings,
  search,
  members,
  role,
  reload,
}: {
  callings: Calling[]
  search: string
  members: Member[]
  role: Role
  reload: () => void
}) {
  const [show, setShow] = useState<Show>('all')
  const words = search.trim().toLowerCase()
  const shown = callings.filter(
    (c) => shows(c, show) && [c.calling, isVacant(c) ? 'vacant' : c.name].some((text) => text.toLowerCase().includes(words)),
  )
  return (
    <>
      <Filter<Show>
        label="Which callings"
        value={show}
        onChange={setShow}
        options={[
          { value: 'all' as const, label: 'All callings' },
          { value: 'vacant' as const, label: 'Vacant' },
          { value: 'public' as const, label: 'On the Ward leaders page' },
        ].map((o) => ({ ...o, count: callings.filter((c) => shows(c, o.value)).length }))}
      />
      {shown.length === 0 && <EmptyState>No callings match.</EmptyState>}
      {AREAS.map((area) => ({ area, items: shown.filter((c) => c.area === area) }))
        .filter(({ items }) => items.length > 0)
        .map(({ area, items }) => (
          <section key={area}>
            <h2 className="mb-2 text-xl">{AREA_LABELS[area]}</h2>
            <List>
              {items.map((calling) => (
                <CallingItem key={calling.id} calling={calling} members={members} role={role} reload={reload} />
              ))}
            </List>
          </section>
        ))}
    </>
  )
}

function CallingsSkeleton() {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3].map((chip) => (
          <Button key={chip} variant="chip" disabled>
            <Skeleton className="w-28" />
          </Button>
        ))}
      </div>
      <section>
        <p className="mb-2 font-display text-xl">
          <Skeleton className="w-48" />
        </p>
        <SkeletonList
          rows={6}
          detail={
            <>
              <span className="block text-base">
                <Skeleton className="w-40" />
              </span>
              <span className="block">
                <Skeleton className="w-64" />
              </span>
            </>
          }
          actions={<Skeleton className="w-24" />}
        />
      </section>
    </>
  )
}

export default function Leaders({ role }: { role: Role }) {
  const callings = useApi('GET /api/portal/leaders')
  const people = useApi('GET /api/portal/members')
  const [search, setSearch] = useState('')
  // Both change together: a member's record shows their callings.
  const reload = () => {
    callings.reload()
    people.reload()
  }
  const members = people.last ?? []
  return (
    <Section
      title="Leaders and callings"
      intro="Every calling in the ward. The public sees only the ones on the Ward leaders page."
      add={{ label: 'Add calling', form: <CallingForm members={members} role={role} onDone={reload} /> }}
    >
      {!callings.error && callings.data?.length !== 0 && (
        <TextField label="Search by name or calling" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      )}
      <Load request={callings} skeleton={<CallingsSkeleton />}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState>No callings yet. Add the first one, like Bishop.</EmptyState>
          ) : (
            <Callings callings={rows} search={search} members={members} role={role} reload={reload} />
          )
        }
      </Load>
    </Section>
  )
}
