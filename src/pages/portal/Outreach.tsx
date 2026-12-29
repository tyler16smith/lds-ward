import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  canSendList,
  fillIn,
  FIRST_NAME,
  blockedFrom,
  hasBooked,
  hasDate,
  hasLink,
  inGroup,
  isChosen,
  LINK,
  LIST_HOURS,
  measure,
  nextRepeat,
  noAnswer,
  previewFor,
  REPEAT_MONTHS,
  repeatStart,
  retriesSince,
  sameName,
  SKIP_REASONS,
  unknownBlanks,
  upcomingInMonth,
  weekOf,
  wentOut,
  whyNotNextOn,
  senderOf,
  whyTooLong,
} from '../../../shared/outreach.ts'
import { presidencyOf, type Role } from '../../../shared/permissions.ts'
import { fitsType, otherLinks, pageAbout, seemsAbout, templateForType, templateOf, templatesFor, type TemplateKey } from '../../../shared/templates.ts'
import {
  CATEGORY_LABELS,
  COST_PER_TEXT,
  MAX_TEXT,
  NO_TEXT_REASONS,
  ORGANIZATION_LABELS,
  ORGANIZATIONS,
  plainPunctuation,
  signature,
  TEXT_CATEGORIES,
  usualCategory,
  whyNotSent,
  type NoTextReason,
  type TextCategory,
  type TextingMode,
  type Organization,
} from '../../../shared/texting.ts'
import { addDays, addMonths, daysBetween, sayDate, sayTime, wardInstant, wardToday, weekday } from '../../../shared/time.ts'
import {
  ActionButton,
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  ConfirmButton,
  EmptyState,
  List,
  ListItem,
  Load,
  Notice,
  Page,
  Skeleton,
  SkeletonBox,
  SkeletonList,
  TextArea,
  TextField,
} from '../../components/ui'
import { Combobox, Select } from '../../components/ui/dropdowns'
import { api, type Response } from '../../lib/api'
import { DAYS, formatDate, formatInstant } from '../../lib/dates'
import { pretend } from '../../lib/pretend'
import { useAction } from '../../lib/useAction'
import { useApi } from '../../lib/useApi'
import { useLive } from '../../lib/useLive'

type Directory = Response<'GET /api/portal/outreach/people'>
type Person = Directory['people'][number]
type Results = Response<'GET /api/portal/outreach/:id'>
type Editing = Response<'GET /api/portal/outreach/repeats/:id'>['repeat']
type Recipient = Results['recipients'][number]

const people = (count: number) => (count === 1 ? '1 person' : `${count} people`)
const names = (list: { name: string }[]) => list.map((p) => p.name).join(', ')
const every = (months: number) => (months === 1 ? 'every month' : months === 12 ? 'every year' : `every ${months} months`)
const sentence = (text: string) => text[0].toUpperCase() + text.slice(1)
const longDate = (iso: string) => formatDate(iso, { weekday: undefined, year: 'numeric' })
const dayAndDate = (iso: string) => formatDate(iso, { year: 'numeric' })
const titleOf = ({ typeName, template }: { typeName: string | null; template: TemplateKey | null }) =>
  typeName ?? (template && templateOf(template).label) ?? 'Message'
/** "$0.43", or less than a cent as "$0.01". */
const dollars = (amount: number) => `$${Math.max(0.01, amount).toFixed(2)}`

const modeNote: Record<TextingMode, string | null> = {
  on: null,
  off: 'We can’t text yet: the ward’s number isn’t set up.',
  test: 'Texting is being tested. Only the test numbers get real texts.',
  simulated: 'Texting isn’t set up here. Texts are saved, but nothing is really sent.',
}

function ModeNote({ mode }: { mode: TextingMode }) {
  return modeNote[mode] && <Notice>{modeNote[mode]}</Notice>
}

// Writing one

/**
 * What a list starts with. `typeId` is the one choice of what it's about: the message, what the link books, and who has
 * already booked. An empty `since` texts those who booked too.
 */
type Draft = {
  who: string
  picked: number[]
  /** Null is a message written from scratch. */
  template: TemplateKey | null
  body: string
  category: TextCategory | null
  typeId: string
  eventId: string
  date: string
  since: string
  followUpTo?: string
}

/** How far back a new list looks for people who already booked. */
const LOOK_BACK_DAYS = 180
const usualSince = () => addDays(wardToday(pretend?.now()), -LOOK_BACK_DAYS)

/** The templates that don't invite anyone to book. Each appointment type is a choice of its own. */
const newsTemplates = (presidency: Organization | null) => templatesFor(presidency).filter((key) => templateOf(key).needs !== 'type')

/** Older messages could have words about one appointment and a link to another. The link decides, as it does in the menu. */
function matchLink(draft: Draft, types: Directory['types'], presidency: Organization | null): Draft {
  const { template, body, typeId } = draft
  if (!template || templateOf(template).needs !== 'type') return draft
  const type = types.find((t) => String(t.id) === typeId)
  if (!type) return { ...draft, template: null, typeId: '' }
  if (fitsType(template, type.slug, presidency)) return draft
  const right = templateForType(type.slug, presidency)
  return { ...draft, template: right, body: body === templateOf(template).body ? templateOf(right).body : body }
}

/** The first message a leader can send, or the one for a type in the address, like ?new=1&type=tithing. */
function firstDraft(role: Role, { types, freeform }: Directory, slug: string | null): Draft {
  const type = types.find((t) => t.slug === slug) ?? (freeform ? undefined : types[0])
  const presidency = presidencyOf(role)
  const template = type ? templateForType(type.slug, presidency) : freeform ? null : newsTemplates(presidency)[0]
  return {
    who: 'all',
    picked: [],
    template,
    body: template ? templateOf(template).body : '',
    category: null,
    typeId: String(type?.id ?? ''),
    eventId: '',
    date: '',
    since: usualSince(),
  }
}

/** A saved message, to change or send again. An event that's over isn't in the menu anymore, so a new one is chosen. */
function savedMessage({ body, template, edited, category, page }: Pick<Results, 'body' | 'template' | 'edited' | 'category' | 'page'>) {
  const { eventId, date } = pageAbout(page)
  return {
    template,
    // Its date and time are filled in, so an unedited one goes back to its blanks.
    body: template && edited === false ? templateOf(template).body : body,
    category,
    eventId: String(eventId ?? ''),
    date: date ?? '',
  }
}

/** A repeating list as it was saved. */
const savedDraft = (saved: Editing): Draft => ({
  ...savedMessage(saved),
  who: saved.rule.who,
  picked: saved.rule.changed,
  typeId: String(saved.typeId ?? saved.rule.notBooked ?? ''),
  since: saved.rule.notBooked === null ? '' : addDays(wardToday(pretend?.now()), -saved.rule.withinDays),
})

const FOLLOW_UP = 'Haven’t booked yet: '
const AGAIN = 'Texted again: '

/** The same message, to those who haven't booked. */
const againDraft = ({ recipients, typeId, audience, createdAt, ...message }: Results): Draft => ({
  ...savedMessage(message),
  who: 'picked',
  picked: recipients.filter((r) => !r.booked).map((r) => r.memberId),
  typeId: String(typeId ?? ''),
  since: typeId === null ? usualSince() : wardToday(new Date(createdAt)),
  followUpTo: (typeId === null ? AGAIN : FOLLOW_UP) + audience.replace(FOLLOW_UP, '').replace(AGAIN, ''),
})

function LeftOut({ who, blocked, unmatched, alreadyBooked }: { who: string; blocked: Person[]; unmatched: string[]; alreadyBooked: number }) {
  if (blocked.length + unmatched.length + alreadyBooked === 0) return null
  const reasons = (Object.keys(NO_TEXT_REASONS) as NoTextReason[])
    .map((reason) => ({ reason, found: blocked.filter((p) => p.blocked === reason) }))
    .filter(({ found }) => found.length > 0)
  return (
    <div className="grid gap-1 text-sm">
      <h3 className="text-lg">{who === 'picked' ? 'Can’t be texted' : 'Left out'}</h3>
      {alreadyBooked > 0 && <p className="text-muted">Already booked: {people(alreadyBooked)}</p>}
      {reasons.map(({ reason, found }) => (
        <p key={reason} className="text-muted">
          {NO_TEXT_REASONS[reason]} ({found.length}): {names(found)}
        </p>
      ))}
      {unmatched.length > 0 && (
        <p className="text-muted">
          Not matched to one member ({unmatched.length}): {unmatched.join(', ')}. Names must be spelled the same as under Members.
        </p>
      )}
    </div>
  )
}

/** Warns before people are sent to a page with nothing to choose. */
function NoTimesWarning({ slug, fix = 'Add hours under Schedules before you send.' }: { slug: string; fix?: string }) {
  const { data } = useApi('GET /api/appointments/slots', { query: { type: slug } })
  if (!data || data.times.length > 0) return null
  return <Notice tone="error">Nobody has open times for this right now. {fix}</Notice>
}

/** The menus' values. `day` is kept apart from the date, so it's still there while a new date is being typed. */
type When = { months: string; day: string; week: number | null; nextOn: string }

const WEEKS = ['first', 'second', 'third', 'fourth', 'last']
const rhythm = ({ months, week, nextOn }: { months: number; week: number | null; nextOn: string }) =>
  every(months) + (week && nextOn ? ` on the ${WEEKS[week - 1]} ${DAYS[weekday(nextOn)]}` : '')

/** How often a list goes out, on which day, and the next date. Changing the day or the date moves the other to match. */
function RepeatFields({
  value,
  onChange,
  from,
  today,
  isNew = false,
}: {
  value: When
  onChange: (value: When) => void
  /** What later dates are counted from now. */
  from: string
  today: string
  /** Adds Never, and suggests a date until someone chooses one. */
  isNew?: boolean
}) {
  const { months, day, week, nextOn } = value
  const [hasPicked, setHasPicked] = useState(!isNew)
  const count = Number(months)
  const later =
    months !== '' && !whyNotNextOn(nextOn, week, today) && nextRepeat(repeatStart(from, count, week, nextOn), count, week, nextOn)
  const base = nextOn || addDays(today, 1)
  const onWeek = (day: string, week: number, near = base) =>
    onChange({ ...value, day, week, nextOn: upcomingInMonth(near, Number(day), week, today) })
  return (
    <>
      <Select
        label="Repeat"
        value={months}
        options={[...(isNew ? [{ value: '', label: 'Never' }] : []), ...REPEAT_MONTHS.map((m) => ({ value: m, label: sentence(every(m)) }))]}
        onChange={(months) => {
          if (hasPicked || !months) return onChange({ ...value, months })
          const suggested = addMonths(today, Number(months))
          onChange({ ...value, months, nextOn: week ? upcomingInMonth(suggested, Number(day), week, today) : suggested })
        }}
      />
      {months && (
        <>
          <Select
            label="On"
            value={week ? day : ''}
            options={[{ value: '', label: 'The same date' }, ...DAYS.map((label, i) => ({ value: i, label }))]}
            onChange={(day) => (day ? onWeek(day, week ?? weekOf(base)) : onChange({ ...value, week: null }))}
          />
          {week && (
            <Select
              label="Which one in the month"
              value={String(week)}
              options={WEEKS.map((name, i) => ({ value: i + 1, label: `${sentence(name)} ${DAYS[Number(day)]}` }))}
              onChange={(week) => onWeek(day, Number(week))}
            />
          )}
          <TextField
            label="Next one on"
            type="date"
            min={addDays(today, 1)}
            max={addMonths(today, 24)}
            value={nextOn}
            onChange={(e) => {
              const nextOn = e.target.value
              setHasPicked(true)
              onChange(nextOn && week ? { ...value, nextOn, day: String(weekday(nextOn)), week: weekOf(nextOn, week) } : { ...value, nextOn })
            }}
            hint={later ? `The one after that is ${dayAndDate(later)}.` : undefined}
            required
          />
        </>
      )}
    </>
  )
}

/** The menus as they were saved. One that's overdue can't keep its date. */
function whenOf({ months, week, nextOn }: Editing, today: string): When {
  const day = weekday(nextOn)
  const soonest = week ? upcomingInMonth(today, day, week, today) : addDays(today, 1)
  return { months: String(months), day: String(day), week, nextOn: nextOn > today ? nextOn : soonest }
}

/** Writes a new list, or changes one that repeats. */
function Compose({
  directory,
  draft: saved,
  editing,
  userName,
  role,
  onSaved,
}: {
  directory: Directory
  draft: Draft
  /** The repeating list being changed. Nobody is texted by saving it. */
  editing?: Editing
  userName: string
  role: Role
  onSaved: (id: number) => void
}) {
  const { types, groups, events, smsName, author, freeform, linkStart, tokenLength, mode } = directory
  // The bishopric can change a presidency's list, and it still goes to that presidency's members.
  const presidency = editing ? editing.organization : presidencyOf(role)
  const [draft] = useState(() => matchLink(saved, types, presidency))
  const [who, setWho] = useState(draft.who)
  // The people whose box was changed: added when picking names, left out otherwise.
  const [changed, setChanged] = useState(() => new Set(draft.picked))
  const [since, setSince] = useState(draft.since)
  const [search, setSearch] = useState('')
  const [body, setBody] = useState(draft.body)
  const [template, setTemplate] = useState(draft.template)
  const [chosenCategory, setCategory] = useState(draft.category)
  const [typeId, setTypeId] = useState(draft.typeId)
  const [eventId, setEventId] = useState(events.some((e) => String(e.id) === draft.eventId) ? draft.eventId : '')
  const [date, setDate] = useState(draft.date)
  // What a template took the place of, so it can be brought back.
  const [replaced, setReplaced] = useState<string | null>(null)
  const [tester, setTester] = useState(() => {
    const me = directory.people.find((p) => !p.blocked && sameName(p.name, userName))
    return me ? String(me.id) : ''
  })
  const [tested, setTested] = useState(false)
  const [repeat, setRepeat] = useState<When>(() =>
    editing ? whenOf(editing, wardToday(pretend?.now())) : { months: '', day: '', week: null, nextOn: '' },
  )
  const box = useRef<HTMLTextAreaElement>(null)
  const lastTry = useRef({ content: '', key: '' })

  // Who
  const whoOptions = [
    // A presidency only gets its own members, so there's nobody to choose between.
    ...(presidency
      ? [{ value: 'all', label: ORGANIZATION_LABELS[presidency] }]
      : [
          { value: 'all', label: 'Everyone' },
          ...ORGANIZATIONS.map((value) => ({ value, label: ORGANIZATION_LABELS[value] })),
          { value: 'man', label: 'Men' },
          { value: 'woman', label: 'Women' },
        ]),
    ...groups.map((g) => ({ value: `group:${g.id}`, label: g.name })),
    { value: 'picked', label: 'Pick names' },
  ]
  const about = types.find((t) => String(t.id) === typeId)
  const started = template ? templateOf(template) : null
  const words = plainPunctuation(body.trim())
  const edited = words !== started?.body
  const linked = hasLink(body)
  const type = linked ? about : undefined
  const event = events.find((e) => String(e.id) === eventId)
  // Which number it goes from, and what it's about, decide who turned it off.
  const typeToBook = type?.id ?? null
  const category = started && !edited ? started.category : (chosenCategory ?? started?.category ?? usualCategory(presidency, typeToBook))
  const sender = senderOf({ organization: presidency, typeId: typeToBook, category })
  const everyone = directory.people.map((p) => ({ ...p, blocked: blockedFrom(p, sender) }))
  const group = everyone.filter((p) => inGroup(p, who, groups))
  const matching = group.filter((p) => !about || !since || !hasBooked(p, about.id, wardInstant(since, '00:00')))
  const canText = matching.filter((p) => !p.blocked)
  const chosen = canText.filter((p) => isChosen(p.id, who, changed))
  const shown = canText.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
  const describe = (booked: string | false | undefined) => [
    draft.followUpTo && who === 'picked'
      ? draft.followUpTo
      : who === 'picked'
        ? 'Picked names'
        : whoOptions.find((o) => o.value === who)?.label,
    who !== 'picked' && chosen.length < canText.length && `except ${canText.length - chosen.length}`,
    booked,
  ]
    .filter(Boolean)
    .join(', ')
  const isFollowUp = Boolean(draft.followUpTo) && who === 'picked'
  const audience = describe(!isFollowUp && about && since && `no ${about.name} since ${longDate(since)}`)

  // What
  const link = linkStart + 'x'.repeat(tokenLength)
  const example = chosen[0]
  const signer = edited ? author : null
  const day = event?.date ?? date
  const filled = fillIn(words, {
    date: day ? sayDate(wardInstant(day, '12:00')) : undefined,
    time: event ? (event.startTime ? sayTime(wardInstant(event.date, event.startTime)) : null) : undefined,
  })
  const preview = (p: Pick<Person, 'name' | 'texted' | 'toldStop'>) =>
    previewFor(filled, p, { smsName, group: sender.group, link, author: signer })
  const sizes = chosen.map((p) => measure(preview(p)))
  const billed = sizes.reduce((total, s) => total + s.texts, 0)
  const written = measure(fillIn(filled, { name: 'Sam', link }))

  /** Puts in other words, keeping what a leader wrote so it can come back. */
  function replaceWith(next: string) {
    if (body.trim() && edited) setReplaced(body)
    setBody(next)
  }

  /** The menu's value: "type:3" for an appointment, a template's key for anything else, or empty for one written from scratch. */
  const choice = started?.needs === 'type' ? `type:${typeId}` : (template ?? '')

  function chooseTemplate(value: string) {
    // The menu also reports a choice that was already on, which mustn't erase anything.
    if (value === choice) return
    const toBook = types.find((t) => value === `type:${t.id}`)
    const key = toBook ? templateForType(toBook.slug, presidency) : ((value || null) as TemplateKey | null)
    const next = key ? templateOf(key) : null
    // Several appointments can share the same words, so what a leader changed still fits.
    if (key !== template) replaceWith(next?.body ?? '')
    setTemplate(key)
    setTypeId(String(toBook?.id ?? ''))
    if (next?.needs !== 'event') setEventId('')
    if (next?.needs !== 'date') setDate('')
    if (next?.needs === 'event' || next?.needs === 'date') setRepeat({ ...repeat, months: '' })
  }

  /** What the link opens, for a message written from scratch: "type:3" or "event:5". */
  function chooseTarget(value: string) {
    const [kind, id = ''] = value.split(':')
    setTypeId(kind === 'type' ? id : '')
    setEventId(kind === 'event' ? id : '')
    if (kind === 'event') setRepeat({ ...repeat, months: '' })
  }

  function insert(blank: string) {
    const at = box.current?.selectionStart ?? body.length
    setBody(body.slice(0, at) + blank + body.slice(box.current?.selectionEnd ?? at))
    box.current?.focus()
  }

  // Repeat
  // An event only happens once.
  const once = eventId !== '' || started?.needs === 'event' || date !== ''
  const months = once ? undefined : REPEAT_MONTHS.find((m) => String(m) === repeat.months)
  // A date would fall behind, so each time looks back the same number of days.
  const today = wardToday(pretend?.now())
  const withinDays = about && since ? Math.max(0, daysBetween(since, today)) : 0
  const lookBack = about && since && `no ${about.name} in the last ${withinDays} days`
  const { week, nextOn } = repeat
  const dateProblem = months ? whyNotNextOn(nextOn, week, today) : null
  const repeatHint = months
    ? `It goes out by itself around noon, to ${who === 'picked' ? 'the same people' : 'whoever is in this group by then'}${lookBack ? ` with ${lookBack}` : ''}. ${
        type ? 'It leaves out anyone who already has one of these coming up. ' : ''
      }${editing ? 'Saving doesn’t text anyone.' : 'You can change, skip or stop it from the list page.'}`
    : undefined

  // Send
  const unknown = unknownBlanks(body)
  const [elsewhere] = otherLinks(words, new URL(linkStart).host)
  const messageProblem = !words
    ? 'Write a message first.'
    : unknown.length > 0
      ? `We can’t fill in ${unknown.join(', ')}. Use ${FIRST_NAME} or ${LINK}.`
      : started?.needs === 'event' && !event
        ? 'Choose the event.'
        : started?.needs === 'date' && !date
          ? 'Choose the date.'
          : started?.needs === 'type' && !linked
            ? 'Add the link back, so they can book.'
            : hasDate(filled)
              ? 'Type the date and time, or choose an event.'
              : linked && !about && !event && !date && !started?.page
                ? 'Choose what the link opens, or take it out.'
                : elsewhere
                  ? `Texts can only link to this site, so take out ${elsewhere}.`
                  : edited && !freeform
                    ? 'Only the ready-made messages can be sent right now, without changes.'
                    : edited
                      ? whyTooLong(filled, { smsName, group: sender.group, author: signer })
                      : null
  const warnings = edited ? seemsAbout(words) : []
  /** What the server needs to know about the message, wherever it's going. */
  const message = {
    ...{ body: words, template },
    // Direct messages are only ever typed in a conversation.
    category: category === 'direct' ? null : category,
    typeId: typeToBook,
    eventId: event?.id ?? null,
    date: date || null,
  }
  const problem = editing
    ? (who === 'picked' && changed.size === 0 && 'Choose at least one person.') || messageProblem || dateProblem
    : (mode === 'off' && modeNote.off) || (chosen.length === 0 && 'Choose at least one person.') || messageProblem || dateProblem || (!canSendList(pretend?.now()) && LIST_HOURS)

  const settings = months && {
    ...{ months, week, nextOn, who, withinDays },
    changed: [...changed],
    notBooked: about && since ? about.id : null,
    audience: describe(lookBack),
  }

  async function save() {
    if (editing) {
      if (!settings) return
      await api('PUT /api/portal/outreach/repeats/:id', {
        id: editing.id,
        body: { ...message, ...settings, was: editing.nextOn },
      })
      return onSaved(editing.id)
    }
    const content = {
      ...message,
      audience,
      memberIds: chosen.map((p) => p.id),
      repeat: settings || null,
    }
    // Trying the same thing again reuses the key, so a lost answer can't make a second list.
    const text = JSON.stringify(content)
    if (lastTry.current.content !== text) lastTry.current = { content: text, key: crypto.randomUUID() }
    const { id } = await api('POST /api/portal/outreach', { body: { ...content, requestKey: lastTry.current.key } })
    onSaved(id)
  }

  return (
    <div className="grid gap-6">
      <ModeNote mode={mode} />

      <Card className="grid gap-4">
        <h2 className="text-2xl">What</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Template"
            value={choice}
            options={[
              ...types.map((t) => ({ value: `type:${t.id}`, label: t.name, group: 'Invite to book' })),
              ...newsTemplates(presidency).map((key) => ({ value: key, label: templateOf(key).label!, group: presidency ? 'News' : 'Ward news' })),
              ...(freeform ? [{ value: '', label: 'Write my own' }] : []),
            ]}
            onChange={chooseTemplate}
            hint={types.length === 0 ? 'To invite people to book, someone has to hold an appointment type. The bishopric or a secretary can add one under Schedules.' : undefined}
          />
          {started?.needs === 'event' && (
            <Select
              label="Event"
              value={eventId}
              options={events.map((e) => ({ value: e.id, label: `${e.title}, ${formatDate(e.date)}` }))}
              onChange={setEventId}
              hint={events.length === 0 ? 'Nothing is coming up on the calendar. Add the event there first.' : undefined}
            />
          )}
          {started?.needs === 'date' && (
            <TextField label="Date" type="date" min={wardToday(pretend?.now())} value={date} onChange={(e) => setDate(e.target.value)} hint="The link opens this day on the calendar." required />
          )}
          {!started && (
            <Select
              label="Link to"
              value={typeId ? `type:${typeId}` : eventId ? `event:${eventId}` : ''}
              options={[
                { value: '', label: 'Nothing' },
                ...types.map((t) => ({ value: `type:${t.id}`, label: `Book: ${t.name}` })),
                ...events.map((e) => ({ value: `event:${e.id}`, label: `${e.title}, ${formatDate(e.date)}` })),
              ]}
              onChange={chooseTarget}
            />
          )}
          {edited && (
            <Select
              label="What it’s about"
              value={category}
              options={TEXT_CATEGORIES.filter((c) => c !== 'direct').map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
              onChange={(value) => setCategory(value as TextCategory)}
              hint="People can turn each kind off, so choose the closest one."
            />
          )}
        </div>
      </Card>

      <Card className="grid gap-4">
        <h2 className="text-2xl">Who</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Text"
            value={who}
            options={whoOptions}
            onChange={(value) => {
              setWho(value)
              setChanged(new Set())
            }}
          />
          {about && (
            <TextField
              label="Leave out anyone who booked since"
              type="date"
              value={since}
              onChange={(e) => setSince(e.target.value)}
              hint={since ? 'Clear the date to text them too.' : 'With no date, people who already booked get a text too.'}
            />
          )}
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg" role="status">
              {people(chosen.length)} {editing ? (chosen.length === 1 ? 'fits this right now' : 'fit this right now') : 'will get a text'}
            </h3>
            {changed.size > 0 && (
              <Button variant="ghost" onClick={() => setChanged(new Set())}>
                {who === 'picked' ? 'Clear' : 'Choose all'}
              </Button>
            )}
          </div>
          {canText.length > 8 && (
            <TextField
              label="Find a name"
              className="mt-2"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          {canText.length > 0 && (
            <div
              role="group"
              aria-label="People"
              className="mt-3 grid max-h-72 overflow-y-auto overscroll-contain rounded-field border border-edge px-4 py-1 sm:grid-cols-2 sm:gap-x-6"
            >
              {shown.map((p) => (
                <Checkbox
                  key={p.id}
                  label={p.name}
                  checked={isChosen(p.id, who, changed)}
                  onChange={() => {
                    const next = new Set(changed)
                    if (!next.delete(p.id)) next.add(p.id)
                    setChanged(next)
                  }}
                />
              ))}
              {shown.length === 0 && <p className="py-2 text-muted">No names match.</p>}
            </div>
          )}
        </div>
        <LeftOut
          who={who}
          blocked={matching.filter((p) => p.blocked)}
          unmatched={groups.find((g) => `group:${g.id}` === who)?.unmatched ?? []}
          alreadyBooked={group.length - matching.length}
        />
      </Card>

      <Card className="grid gap-4">
        <h2 className="text-2xl">Message</h2>
        <div>
          <TextArea
            ref={box}
            label="What to say"
            rows={5}
            maxLength={MAX_TEXT}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            readOnly={!freeform}
            hint="Phones show texts on their lock screens. Don’t mention anything private, like worthiness, money, health or temple recommends."
            required
          />
          <div className="mt-2 flex flex-wrap gap-2">
            {freeform && (
              <Button variant="chip" onClick={() => insert(FIRST_NAME)}>
                Add first name
              </Button>
            )}
            {freeform && (about || event || date || started?.page) && !linked && (
              <Button variant="chip" onClick={() => insert(LINK)}>
                Add link
              </Button>
            )}
            {replaced !== null ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setBody(replaced)
                  setReplaced(null)
                }}
              >
                Bring back what I wrote
              </Button>
            ) : (
              started &&
              edited && (
                <Button variant="ghost" onClick={() => replaceWith(started.body)}>
                  Use the ready-made message
                </Button>
              )
            )}
          </div>
        </div>
        {warnings.length > 0 && (
          <Notice>
            This looks like it’s about {warnings.join(' and ')}. People signed up for ward news, not that, and it can get our numbers blocked.
          </Notice>
        )}
        {type && <NoTimesWarning key={type.slug} slug={type.slug} />}
        {body.trim() && (
          <div>
            <h3 className="text-lg">{example ? `What ${example.name} will see` : 'What they’ll see'}</h3>
            <p className="mt-2 max-w-md rounded-card rounded-bl-md bg-subtle px-4 py-2.5 wrap-anywhere whitespace-pre-line">
              {preview(example ?? { name: 'Sam', texted: [], toldStop: [] })}
            </p>
            {example && (
              <p className="mt-2 text-sm text-muted">
                {sizes[0].length} characters, sent as {sizes[0].texts === 1 ? '1 text' : `${sizes[0].texts} texts`}.
                {` About ${billed === 1 ? '1 text' : `${billed} texts`} in all, or ${dollars(billed * COST_PER_TEXT)}.`}
                {type && ' Everyone’s link is their own.'}
                {signer && ` It’s signed “${signature(signer)}” because you wrote it.`}
                {chosen.some((p) => !p.texted.includes(sender.group)) && ' A first text also asks them to save the number and says how to stop.'}
              </p>
            )}
          </div>
        )}
        {written.unusual.length > 0 && (
          <Notice>
            <p>
              {written.unusual.join(' ')} {written.unusual.length === 1 ? 'makes' : 'make'} each text hold 70 characters
              instead of 160, so it costs more to send.
            </p>
          </Notice>
        )}
      </Card>

      <Card className="grid gap-4">
        <h2 className="text-2xl">{editing ? 'Repeat' : 'Send'}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <Combobox
            label="Test it on yourself first"
            className="min-w-0 flex-1 basis-56"
            required
            value={tester}
            onChange={(value) => {
              setTester(value)
              setTested(false)
            }}
            groups={[
              { items: everyone.filter((p) => !p.blocked).map((p) => ({ value: String(p.id), label: p.name })) },
            ]}
          />
          <ActionButton
            variant="secondary"
            onAction={async () => {
              setTested(false)
              if (messageProblem) throw new Error(messageProblem)
              if (!tester) throw new Error('Choose yourself first.')
              await api('POST /api/portal/outreach/test', {
                body: { ...message, memberId: Number(tester) },
              })
              setTested(true)
            }}
          >
            Send test
          </ActionButton>
          <p className="basis-full text-sm text-muted">
            {tested && (
              <span role="status" className="font-semibold text-pine">
                Test sent.{' '}
              </span>
            )}
            Your name is here if you’re under Members and agreed to texts.{type && ' The test has the ordinary booking link.'}
          </p>
        </div>
        <div className="grid gap-4 border-t border-edge pt-4 sm:grid-cols-2">
          {once ? (
            <p className="text-sm text-muted sm:col-span-2">It’s about one day, so it can’t repeat.</p>
          ) : (
            <RepeatFields value={repeat} onChange={setRepeat} from={editing?.startsOn ?? today} today={today} isNew={!editing} />
          )}
          {repeatHint && <p className="text-sm text-muted sm:col-span-2">{repeatHint}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-edge pt-4">
          {editing ? (
            <ActionButton
              variant="primary"
              onAction={async () => {
                if (problem) throw new Error(problem)
                await save()
              }}
            >
              Save changes
            </ActionButton>
          ) : (
            <ConfirmButton
              variant="primary"
              label={`Text ${people(chosen.length)}`}
              title={`Text ${people(chosen.length)} now${months ? `, and again ${rhythm({ months, week, nextOn })}` : ''}?`}
              detail={`${who === 'all' && !presidency ? 'This goes to the whole ward. ' : ''}Each person gets their own text, and replies come to Messages. Texts can’t be taken back.${
                months ? ` The next one goes out by itself on ${dayAndDate(nextOn)}.` : ''
              }`}
              confirmLabel="Send now"
              cancelLabel="Not yet"
              disabled={Boolean(problem)}
              onConfirm={save}
            />
          )}
          {problem && !editing && <p className="text-sm text-muted">{problem}</p>}
        </div>
      </Card>
    </div>
  )
}

function ComposeSkeleton({ last = 'Send' }: { last?: string }) {
  return (
    <div className="grid gap-6">
      {[
        { title: 'What', height: 'h-20' },
        { title: 'Who', height: 'h-80' },
        { title: 'Message', height: 'h-120' },
        { title: last, height: 'h-60' },
      ].map(({ title, height }) => (
        <Card key={title} className="grid gap-4">
          <h2 className="text-2xl">{title}</h2>
          <SkeletonBox className={`${height} rounded-field`} />
        </Card>
      ))}
    </div>
  )
}

const back = { to: '/portal/outreach', label: 'All lists' }

function NewList({
  userName,
  role,
  type,
  onSaved,
}: {
  userName: string
  role: Role
  type: string | null
  onSaved: (id: number) => void
}) {
  const directory = useApi('GET /api/portal/outreach/people')
  return (
    <Page title="Text a list" back={back} intro="Each person gets their own text, from a shared number and not your phone. Nobody sees who else got one.">
      <Load request={directory} skeleton={<ComposeSkeleton />}>
        {(data) => <Compose directory={data} draft={firstDraft(role, data, type)} userName={userName} role={role} onSaved={onSaved} />}
      </Load>
    </Page>
  )
}

function EditRepeat({ id, userName, role, onSaved }: { id: number; userName: string; role: Role; onSaved: () => void }) {
  const request = useApi('GET /api/portal/outreach/repeats/:id', { id })
  return (
    <Page title="Edit repeating text" back={back} intro="Changes start with the next one. Lists it already sent stay as they were.">
      <Load request={request} skeleton={<ComposeSkeleton last="Repeat" />}>
        {({ repeat, directory }) => (
          <Compose
            directory={directory}
            draft={savedDraft(repeat)}
            editing={repeat}
            userName={userName}
            role={role}
            onSaved={onSaved}
          />
        )}
      </Load>
    </Page>
  )
}

function TextAgain({ id, userName, role, onSaved }: { id: number; userName: string; role: Role; onSaved: (id: number) => void }) {
  const directory = useApi('GET /api/portal/outreach/people')
  const list = useApi('GET /api/portal/outreach/:id', { id })
  return (
    <Page title="Text again" back={back} intro="This starts with the same message and people, without anyone who has booked. You can change who gets it and what it says.">
      <Load request={list} skeleton={<ComposeSkeleton />}>
        {(old) => (
          <Load request={directory} skeleton={<ComposeSkeleton />}>
            {(data) => <Compose directory={data} draft={againDraft(old)} userName={userName} role={role} onSaved={onSaved} />}
          </Load>
        )}
      </Load>
    </Page>
  )
}

// Results

const filters: { key: string; label: string; shows: (r: Recipient) => boolean }[] = [
  { key: 'all', label: 'Everyone', shows: () => true },
  { key: 'booked', label: 'Booked', shows: (r) => r.booked },
  { key: 'replied', label: 'Replied', shows: (r) => r.replied },
  { key: 'silent', label: 'No answer yet', shows: noAnswer },
  { key: 'sent', label: 'Sent', shows: wentOut },
  { key: 'delivered', label: 'Delivered', shows: (r) => r.outcome === 'delivered' },
  { key: 'failed', label: 'Failed', shows: (r) => r.outcome === 'failed' },
  { key: 'unknown', label: 'Not sure', shows: (r) => r.outcome === 'unknown' },
  { key: 'skipped', label: 'Left out', shows: (r) => r.outcome === 'skipped' },
  { key: 'waiting', label: 'Not texted yet', shows: (r) => r.outcome === 'waiting' || r.outcome === 'sending' },
]

function outcomeLine({ outcome, error, skipReason, simulated }: Recipient) {
  switch (outcome) {
    case 'waiting':
      return 'Not texted yet'
    case 'sending':
      return 'Sending'
    case 'failed':
      return `Not sent: ${whyNotSent(error)}`
    case 'unknown':
      return 'We can’t tell if this went out. Check with them before texting again.'
    case 'skipped':
      return `Left out: ${skipReason ? SKIP_REASONS[skipReason] : 'Can’t be texted'}`
    case 'delivered':
      return 'Delivered'
    default:
      return simulated ? 'Not really sent' : 'Sent'
  }
}

/** Keeps asking the server to text the next few people. It stops when this page closes, and nobody is texted twice. */
function useSending(id: number, onProgress: () => void) {
  const { busy, error, run } = useAction()
  const [trouble, setTrouble] = useState(false)
  const open = useRef(true)
  const wanted = useRef(false)
  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
    }
  }, [])
  const send = useCallback(async () => {
    wanted.current = true
    setTrouble(false)
    await run(async () => {
      let left = true
      while (left && wanted.current && open.current) {
        const answer = await api('POST /api/portal/outreach/:id/continue', { id })
        onProgress()
        setTrouble(answer.trouble)
        left = answer.waiting > 0 && !answer.trouble
      }
    })
    // Even a failed request may have texted some people.
    onProgress()
  }, [id, onProgress, run])
  const pause = () => {
    wanted.current = false
  }
  return { sending: busy, error, trouble, send, pause }
}

function Progress({
  list,
  startNow,
  onStarted,
  reload,
}: {
  list: Results
  startNow: boolean
  onStarted: () => void
  reload: () => void
}) {
  const { sending, error, trouble, send, pause } = useSending(list.id, reload)
  const started = useRef(false)
  useEffect(() => {
    if (!startNow || started.current) return
    started.current = true
    onStarted()
    void send()
  }, [startNow, onStarted, send])
  const waiting = list.recipients.filter((r) => r.outcome === 'waiting').length
  if (waiting === 0 && !sending && !error && !trouble) return null
  const total = list.recipients.length
  return (
    <Notice tone={error || trouble ? 'error' : 'info'}>
      <p>
        {sending ? 'Sending: ' : ''}
        {total - waiting} of {total} done.{' '}
        {sending
          ? 'Keep this page open.'
          : error ||
            (trouble
              ? 'Bird isn’t taking our texts, so we stopped. Check the setup, or try again in a few minutes.'
              : waiting > 0 && `${people(waiting)} ${waiting === 1 ? 'hasn’t' : 'haven’t'} been texted.`)}
        {!sending && waiting > 0 && list.automatic && new Date(list.createdAt) >= retriesSince() && ' We’ll try again around noon tomorrow.'}
      </p>
      {waiting > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {sending ? (
            <Button variant="secondary" onClick={pause}>
              Pause
            </Button>
          ) : (
            <>
              <Button onClick={() => void send()}>Continue</Button>
              <ConfirmButton
                label="Don’t text the rest"
                title={`Leave out the other ${people(waiting)}?`}
                detail="They won’t be texted for this list. You can still text them another time."
                confirmLabel="Leave them out"
                cancelLabel="Go back"
                onConfirm={async () => {
                  await api('POST /api/portal/outreach/:id/stop', { id: list.id })
                  reload()
                }}
              />
            </>
          )}
        </div>
      )}
    </Notice>
  )
}

function ResultList({ list }: { list: Results }) {
  const [filter, setFilter] = useState('all')
  const { recipients } = list
  const shown = recipients.filter(filters.find((f) => f.key === filter)!.shows)
  return (
    <>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {filters
          .map((f) => ({ ...f, count: recipients.filter(f.shows).length }))
          .filter((f) => f.count > 0 || f.key === filter || (f.key === 'booked' && list.typeId !== null))
          .map((f) => (
            <Button key={f.key} variant="chip" aria-pressed={f.key === filter} onClick={() => setFilter(f.key)}>
              {f.label} ({f.count})
            </Button>
          ))}
      </div>
      {shown.length === 0 ? (
        <EmptyState>Nobody yet.</EmptyState>
      ) : (
        <List>
          {shown.map((r) => (
            <ListItem
              key={r.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {r.name}
                  {r.booked && <Badge>Booked</Badge>}
                  {r.replied && <Badge>Replied</Badge>}
                </span>
              }
              detail={<span className={r.outcome === 'failed' || r.outcome === 'unknown' ? 'text-danger' : ''}>{outcomeLine(r)}</span>}
              actions={
                r.threadId !== null && (
                  <ButtonLink variant="ghost" to={`/portal/messages?thread=${r.threadId}`} aria-label={`Open texts with ${r.name}`}>
                    Open texts
                  </ButtonLink>
                )
              }
            />
          ))}
        </List>
      )}
    </>
  )
}

function ResultsSkeleton() {
  return (
    <>
      <SkeletonBox className="h-28 rounded-card" />
      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4].map((i) => (
          <Button key={i} variant="chip" disabled>
            <Skeleton className="w-24" />
          </Button>
        ))}
      </div>
      <SkeletonList rows={6} detail={<Skeleton className="w-32" />} actions={<Skeleton className="w-20" />} />
    </>
  )
}

function OneList({ id, startNow, onStarted }: { id: number; startNow: boolean; onStarted: () => void }) {
  const request = useLive(useApi('GET /api/portal/outreach/:id', { id }))
  const list = request.data
  const { reload } = request
  return (
    <Page
      wide
      back={back}
      title={list ? titleOf(list) : 'List'}
      action={
        list?.recipients.some((r) => !r.booked) &&
        list.recipients.every((r) => r.outcome !== 'waiting') && (
          <ButtonLink to={`/portal/outreach?again=${id}`}>{list.typeId === null ? 'Text them again' : 'Text those who haven’t booked'}</ButtonLink>
        )
      }
    >
      <div className="grid gap-6">
        <Load request={request} skeleton={<ResultsSkeleton />}>
          {(data) => (
            <>
              <Progress list={data} startNow={startNow} onStarted={onStarted} reload={reload} />
              <Card>
                <p className="text-sm text-muted">
                  {data.automatic && 'Sent by itself. '}
                  {data.audience}. {data.authorName ?? 'A former leader'}, {formatInstant(data.createdAt)}
                </p>
                <p className="mt-2 wrap-anywhere whitespace-pre-line">{data.body}</p>
                {data.linksOff ? (
                  <p className="mt-2 text-sm text-muted">Its booking links are turned off.</p>
                ) : (
                  data.typeId !== null && (
                    <div className="mt-2 -ml-3">
                      <ConfirmButton
                      label="Turn off its links"
                      title="Turn off this list’s booking links?"
                      detail="Everyone who opens one will see that it stopped working. You can’t turn them back on. Appointments already booked stay."
                      confirmLabel="Turn them off"
                      onConfirm={async () => {
                        await api('DELETE /api/portal/outreach/:id/links', { id })
                        reload()
                      }}
                      />
                    </div>
                  )
                )}
              </Card>
              <ResultList list={data} />
            </>
          )}
        </Load>
      </div>
    </Page>
  )
}

type Repeat = Response<'GET /api/portal/outreach'>['repeats'][number]

/** Lists that will go out by themselves, with what's next. */
function Repeats({ repeats, reload }: { repeats: Repeat[]; reload: () => void }) {
  const today = wardToday(pretend?.now())
  return (
    <section className="grid gap-3">
      <h2 className="text-2xl">Repeating</h2>
      <List>
        {repeats.map((r) => (
          <ListItem
            key={r.id}
            title={`${titleOf(r)}, ${rhythm(r)}`}
            detail={
              <>
                <span className="block">
                  {r.nextOn < today ? `Was due ${dayAndDate(r.nextOn)}. We try each day around noon` : `Next on ${dayAndDate(r.nextOn)}, around noon`}
                </span>
                <span className="block">
                  {r.audience}. {r.people === 0 ? 'Nobody fits this right now' : `${people(r.people)} right now`}. Set up by {r.authorName ?? 'a former leader'}
                </span>
              </>
            }
            actions={
              <>
                <ButtonLink variant="secondary" to={`/portal/outreach?repeat=${r.id}`}>
                  Edit
                </ButtonLink>
                <ConfirmButton
                  label="Skip next"
                  variant="ghost"
                  title={`Skip ${dayAndDate(r.nextOn)}?`}
                  detail={`Nobody is texted then. It goes out again on ${dayAndDate(r.afterNext)}.`}
                  confirmLabel="Skip it"
                  cancelLabel="Go back"
                  onConfirm={async () => {
                    await api('POST /api/portal/outreach/repeats/:id/skip', { id: r.id, body: { nextOn: r.nextOn } })
                    reload()
                  }}
                />
                <ConfirmButton
                  label="Stop"
                  title={`Stop texting “${r.audience}” ${rhythm(r)}?`}
                  detail="It won’t go out again. The lists it already sent stay here."
                  confirmLabel="Stop repeating"
                  cancelLabel="Keep it"
                  onConfirm={async () => {
                    await api('DELETE /api/portal/outreach/repeats/:id', { id: r.id })
                    reload()
                  }}
                />
              </>
            }
          >
            <p className="mt-2 line-clamp-2 text-sm wrap-anywhere">{r.body}</p>
            {r.typeSlug && r.nextOn <= addDays(today, 7) && (
              <div className="mt-3">
                <NoTimesWarning slug={r.typeSlug} fix="This waits until someone adds hours under Schedules." />
              </div>
            )}
          </ListItem>
        ))}
      </List>
    </section>
  )
}

function AllLists() {
  const request = useApi('GET /api/portal/outreach')
  return (
    <Page
      wide
      title="Text a list"
      intro="Text many members at once. Each gets their own text, and replies come to Messages."
      action={<ButtonLink to="/portal/outreach?new=1">New text</ButtonLink>}
    >
      <Load request={request} skeleton={<SkeletonList rows={4} detail={<Skeleton className="w-64" />} actions={<Skeleton className="w-24" />} />}>
        {({ mode, lists, repeats }) => (
          <div className="grid gap-6">
            <ModeNote mode={mode} />
            {repeats.length > 0 && <Repeats repeats={repeats} reload={request.reload} />}
            {repeats.length > 0 && <h2 className="-mb-3 text-2xl">Sent</h2>}
            {lists.length === 0 ? (
              <EmptyState>No lists yet. Choose New text to write the first one.</EmptyState>
            ) : (
              <List>
                {lists.map((list) => (
                  <ListItem
                    key={list.id}
                    title={titleOf(list)}
                    detail={
                      <>
                        <span className="block">
                          {list.audience}. {formatInstant(list.createdAt)}
                        </span>
                        <span className="block">
                          {[
                            people(list.people),
                            list.typeId !== null && `${list.booked} booked`,
                            list.waiting > 0 && `${list.waiting} not texted yet`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </>
                    }
                    actions={
                      <ButtonLink variant="ghost" to={`/portal/outreach?list=${list.id}`}>
                        {list.waiting > 0 ? 'Continue' : 'See results'}
                      </ButtonLink>
                    }
                  />
                ))}
              </List>
            )}
          </div>
        )}
      </Load>
    </Page>
  )
}

/** Texting many members at once: the lists so far, a new one, or how one went. */
export default function Outreach({ userName, role }: { userName: string; role: Role }) {
  const [params, setParams] = useSearchParams()
  // Only a list sent from this page starts by itself. After a reload, someone has to press Continue.
  const [justSaved, setJustSaved] = useState<number | null>(null)
  const listId = Number(params.get('list')) || null
  const againId = Number(params.get('again')) || null
  const repeatId = Number(params.get('repeat')) || null
  const open = (id: number) => {
    setJustSaved(id)
    // Replaced, so Back doesn't return to a message that already went.
    setParams({ list: String(id) }, { replace: true })
  }
  if (listId) return <OneList key={listId} id={listId} startNow={listId === justSaved} onStarted={() => setJustSaved(null)} />
  if (againId) return <TextAgain key={againId} id={againId} userName={userName} role={role} onSaved={open} />
  if (repeatId) {
    return <EditRepeat key={repeatId} id={repeatId} userName={userName} role={role} onSaved={() => setParams({}, { replace: true })} />
  }
  if (params.get('new')) return <NewList type={params.get('type')} userName={userName} role={role} onSaved={open} />
  return <AllLists />
}
