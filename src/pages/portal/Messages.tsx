import { ArrowLeft, CalendarCheck, Check, ChevronDown, UserRound, UserRoundPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { can, presidencyOf, type Role } from '../../../shared/permissions.ts'
import { formatMobile, INBOX_LABELS, MAX_TEXT, NUMBER_GROUPS, NUMBER_LABELS, ORGANIZATION_LABELS, whyNotSent, type NoTextReason, type NumberGroup, type TextingMode } from '../../../shared/texting.ts'
import { ActionButton, Button, Composer, FullPage, Load, LoadError, MediaButton, SidePanel, Skeleton, SkeletonBox } from '../../components/ui'
import { DropdownMenu, SearchMenu, Select } from '../../components/ui/dropdowns'
import { api, mediaUrl, type Response } from '../../lib/api'
import { formatInstant, formatShort } from '../../lib/dates'
import { useAction } from '../../lib/useAction'
import { useApi, type ApiResult } from '../../lib/useApi'
import { useLive } from '../../lib/useLive'
import { MemberForm } from './MemberForm'

type Threads = Response<'GET /api/portal/messages'>['threads']
type Thread = Response<'GET /api/portal/messages/:id'>
type Message = Thread['messages'][number]

const blockedWhy: Record<NoTextReason, string> = {
  opted_out: 'They replied STOP, so nobody can text them. They can text START to get texts again.',
  no_consent: 'This phone isn’t signed up for your ward’s texts. They can sign up on the site’s Texts page.',
  turned_off: 'They turned off direct messages from your group.',
  no_number: 'We don’t have a number for them.',
  unreadable: 'Their number can’t be read. It has to be fixed under Members.',
  paused: 'Texts are paused for now. The person who runs this site can turn them back on.',
  testing: 'Texting is still being tested, and this isn’t one of the test numbers.',
}

const modeNote: Record<TextingMode, string | null> = {
  on: null,
  off: 'We can’t text yet: the ward’s number isn’t set up.',
  test: 'Texting is being tested. Only the test numbers get real texts.',
  simulated: 'Texting isn’t set up here. Texts are saved, but nothing is really sent.',
}

const pictureNote = (count: number) => (count === 1 ? 'Sent a picture' : `Sent ${count} pictures`)
const whoIs = ({ name, mobile }: { name: string | null; mobile: string }) => name ?? formatMobile(mobile)

const filters = [
  { key: 'open', label: 'Open', shows: (t: Threads[number]) => !t.done, empty: 'Nothing needs an answer here.' },
  { key: 'unread', label: 'Unread', shows: (t: Threads[number]) => t.unread, empty: 'You’ve read everything.' },
  {
    key: 'unknown',
    label: 'Unknown',
    shows: (t: Threads[number]) => t.name === null,
    empty: 'No texts from numbers we don’t know.',
  },
  { key: 'done', label: 'Done', shows: (t: Threads[number]) => t.done, empty: 'Nothing is marked done yet.' },
] as const

const avatarColors = ['bg-pine', 'bg-org-activities', 'bg-org-institute', 'bg-org-temple', 'bg-org-quorum']

/** Someone's initials, always in the same color. A number we don't know gets a plain figure. */
function Avatar({ name, memberId }: { name: string | null; memberId: number | null }) {
  const shape = 'flex size-11 shrink-0 items-center justify-center rounded-full'
  if (!name) {
    return (
      <span aria-hidden className={`${shape} bg-edge text-muted`}>
        <UserRound className="size-5" />
      </span>
    )
  }
  const words = name.trim().split(/\s+/)
  const initials = [words[0], words.length > 1 ? words.at(-1)! : ''].map((word) => [...word][0] ?? '').join('')
  return (
    <span aria-hidden className={`${shape} font-semibold text-white uppercase ${avatarColors[(memberId ?? 0) % avatarColors.length]}`}>
      {initials}
    </span>
  )
}

const rowClass = 'flex w-full items-start gap-3 border-b border-edge px-4 py-3.5 text-left'
const paneNote = 'p-4 text-muted'

const inboxOptions = [
  ...NUMBER_GROUPS.map((group) => ({ value: group as string, label: INBOX_LABELS[group] })),
  { value: '', label: 'All four' },
]

function ThreadList({
  request,
  role,
  openId,
  onOpen,
}: {
  request: ApiResult<Response<'GET /api/portal/messages'>>
  role: Role
  openId: number | null
  onOpen: (id: number) => void
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]['key']>('open')
  const [chosen, setChosen] = useState<string | null>(null)
  const { shows, empty } = filters.find((f) => f.key === filter)!
  const all = request.data?.threads ?? []
  const everyInbox = presidencyOf(role) === null
  // Opens on the bishopric's, or on the one a link leads to.
  const inbox = everyInbox ? (chosen ?? all.find((t) => t.id === openId)?.group ?? 'executive_secretary') : ''
  const isHere = (t: Threads[number]) => inbox === '' || t.group === inbox
  const unread = all.filter((t) => t.unread && isHere(t)).length
  const elsewhere = all.filter((t) => t.unread).length - unread
  return (
    <>
      <div className="flex min-h-18 items-center justify-between gap-2 pr-2 pl-4">
        <h1 className="text-2xl">Messages</h1>
        {unread > 0 && (
          <ActionButton onAction={() => api('POST /api/portal/messages/read', { body: { group: (inbox || undefined) as NumberGroup | undefined } }).then(request.reload)}>
            Mark all as read
          </ActionButton>
        )}
      </div>
      {everyInbox && (
        <div className="px-4 pb-2">
          <Select label="Inbox" hideLabel options={inboxOptions} value={inbox} onChange={setChosen} />
          {elsewhere > 0 && <p className="pt-1 text-sm text-muted">{elsewhere} unread in other inboxes</p>}
        </div>
      )}
      <div role="group" aria-label="Show" className="flex border-b border-edge px-1">
        {filters.map((f) => (
          <Button
            key={f.key}
            variant="plain"
            aria-pressed={f.key === filter}
            className="-mb-px min-h-11 border-b-2 border-transparent px-3 text-muted transition-colors hover:text-ink aria-pressed:border-primary aria-pressed:font-semibold aria-pressed:text-ink"
            onClick={() => setFilter(f.key)}
          >
            {f.label}
            {f.key === 'unread' && unread > 0 && ` (${unread})`}
          </Button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {request.error ? (
          <div className="p-4">
            <LoadError request={request} />
          </div>
        ) : (
          <Load request={request} skeleton={<ThreadListSkeleton />}>
            {({ threads }) => {
              const shown = threads.filter((t) => isHere(t) && shows(t))
              if (threads.length === 0) {
                return <p className={paneNote}>No texts yet. They show up here when someone books with texts on, or texts the ward.</p>
              }
              if (shown.length === 0) return <p className={paneNote}>{empty}</p>
              return (
                <ul>
                  {shown.map((t) => (
                    <li key={t.id}>
                      <Button
                        variant="plain"
                        aria-current={t.id === openId ? 'true' : undefined}
                        className={`${rowClass} -outline-offset-2 transition-colors hover:bg-subtle/60 aria-[current=true]:bg-subtle`}
                        onClick={() => onOpen(t.id)}
                      >
                        <Avatar name={t.name} memberId={t.memberId} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-3">
                            <span className={`truncate ${t.unread ? 'font-bold' : 'font-semibold'}`}>{whoIs(t)}</span>
                            <span className="shrink-0 text-sm text-muted">{formatShort(t.last.at)}</span>
                          </span>
                          <span className="flex items-start justify-between gap-3">
                            <span className={`line-clamp-2 text-sm wrap-anywhere ${t.unread ? 'text-ink' : 'text-muted'}`}>
                              {t.last.status === 'failed' && <span className="text-danger">Not sent: </span>}
                              {t.last.direction === 'out' && t.last.status !== 'failed' && 'Ward: '}
                              {t.last.body || pictureNote(t.last.pictures)}
                              {(t.assigned || inbox === '') && (
                                <span className="block">
                                  {[inbox === '' && everyInbox && INBOX_LABELS[t.group], t.mine ? 'Yours' : t.assigned].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </span>
                            {t.unread && (
                              <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-primary">
                                <span className="sr-only">Unread</span>
                              </span>
                            )}
                          </span>
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            }}
          </Load>
        )}
      </div>
    </>
  )
}

function ThreadListSkeleton() {
  return (
    <ul>
      {['w-32', 'w-40', 'w-28', 'w-36', 'w-32'].map((width, i) => (
        <li key={i} className={rowClass}>
          <SkeletonBox className="size-11 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">
              <Skeleton className={width} />
            </span>
            <span className="block text-sm">
              <Skeleton className="w-full" />
            </span>
            <span className="block text-sm">
              <Skeleton className="w-2/3" />
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

function statusLine({ status, error, sendAt }: Message) {
  switch (status) {
    case 'failed':
      return `Not sent: ${whyNotSent(error)}`
    case 'unknown':
      return 'We can’t tell if this went out. Check with them before sending it again.'
    case 'waiting':
      return `Goes out ${formatInstant(sendAt!)}`
    case 'simulated':
      return 'Not really sent'
    case 'delivered':
      return 'Delivered'
    case 'sent':
      return 'Sent'
    default:
      return 'Sending'
  }
}

const mediaClass = 'size-40 rounded-card sm:size-48'

/** The pictures and videos that came with a text. Bird keeps them for 30 days, so they load on their own. */
function Attachments({ id, count, from }: { id: number; count: number; from: string }) {
  const request = useApi('GET /api/portal/texts/:id/media', { id })
  if (request.error) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <p className="italic">{pictureNote(count)}, but we can’t show {count === 1 ? 'it' : 'them'} right now.</p>
        <Button variant="ghost" onClick={request.reload}>
          Try again
        </Button>
      </div>
    )
  }
  // The boxes are the same size as the pictures, so the conversation doesn't jump when they arrive.
  if (!request.data) {
    return (
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: count }, (_, i) => (
          <SkeletonBox key={i} className={mediaClass} />
        ))}
      </div>
    )
  }
  const shown = request.data.flatMap(({ file, kind }) =>
    kind === 'other' ? [] : [{ kind, src: mediaUrl(id, file), alt: `${kind === 'video' ? 'Video' : 'Picture'} from ${from}` }],
  )
  const others = Math.max(count, request.data.length) - shown.length
  return (
    <>
      {shown.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {shown.map((item, i) => (
            <MediaButton key={item.src} items={shown} index={i} className={mediaClass} />
          ))}
        </div>
      )}
      {others > 0 && (
        <p className="text-sm text-muted italic">
          {others === 1 ? 'Sent a file we can’t show here' : `Sent ${others} files we can’t show here`}
        </p>
      )}
    </>
  )
}

const sentAt = (message: Message) => message.sendAt ?? message.createdAt
const PAUSE = 15 * 60 * 1000

/** One text or appointment line, with the time above it after a pause and the sender's name when it changes. */
function Item({ message, before, from }: { message: Message; before?: Message; from: string }) {
  const { direction, body, pictures, status } = message
  const waiting = status === 'waiting'
  const paused = !before || new Date(sentAt(message)).getTime() - new Date(sentAt(before)).getTime() > PAUSE
  // One that hasn't gone out says when it will, underneath.
  const time = paused && !waiting && (
    <p className="self-center pt-3 text-center text-sm text-muted first:pt-0">{formatInstant(sentAt(message))}</p>
  )
  if (direction === 'event') {
    return (
      <li className="flex flex-col gap-2">
        {time}
        <p className="flex items-center justify-center gap-2 text-sm text-muted">
          <CalendarCheck aria-hidden className="size-4 shrink-0" />
          {body}
        </p>
      </li>
    )
  }
  const ours = direction === 'out'
  const problem = status === 'failed' || status === 'unknown'
  const look = problem
    ? 'border border-danger/40 bg-danger/10'
    : waiting
      ? 'border border-dashed border-line'
      : ours
        ? 'bg-primary text-white'
        : 'bg-subtle'
  const sender = (m: Message) => (m.kind === 'automatic' ? 'Automatic' : (m.authorName ?? 'A former leader'))
  const named = ours && (paused || before?.direction !== 'out' || sender(before) !== sender(message))
  return (
    <li className="flex flex-col gap-1">
      {time}
      {named && <p className="self-end px-1 text-sm text-muted">{sender(message)}</p>}
      {pictures > 0 && <Attachments id={message.id} count={pictures} from={from} />}
      {body && (
        <div
          className={`max-w-[85%] rounded-card px-4 py-2.5 wrap-anywhere whitespace-pre-line sm:max-w-[75%] ${look} ${ours ? 'self-end rounded-br-md' : 'self-start rounded-bl-md'}`}
        >
          {body}
        </div>
      )}
      {ours && (
        <p className={`max-w-[85%] self-end px-1 text-right text-sm ${problem ? 'text-danger' : 'text-muted'}`}>
          {statusLine(message)}
        </p>
      )}
    </li>
  )
}

/** What we know about the member, for when the name alone isn't enough. */
function MemberCard({ mobile, member }: { mobile: string; member: NonNullable<Thread['member']> }) {
  const rows = [
    ['Phone', formatMobile(mobile)],
    ['Number under Members', member.mobile === mobile ? null : member.phone],
    ['Email', member.email],
    ['Apartment', member.apartment],
    [member.callings.length > 1 ? 'Callings' : 'Calling', member.callings.join(', ')],
    ['Organization', member.organization && ORGANIZATION_LABELS[member.organization]],
  ].filter(([, value]) => value)
  return (
    <dl className="grid gap-2">
      {rows.map(([title, value]) => (
        <div key={title}>
          <dt className="text-sm text-muted">{title}</dt>
          <dd className="wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Who the conversation is with, for someone who can't change it. */
function Who({ thread }: { thread: Thread }) {
  return (
    <span className="flex items-center gap-3 py-1">
      <Avatar name={thread.name} memberId={thread.memberId} />
      <span className="min-w-0">
        <span className="block truncate text-xl">{whoIs(thread)}</span>
        {thread.name && <span className="block font-sans text-sm font-normal text-muted">{formatMobile(thread.mobile)}</span>}
      </span>
    </span>
  )
}

/** Who the conversation is with. Click it to say whose number this is, or to add them as a new member. */
function WhoButton({ thread, onDone }: { thread: Thread; onDone: () => void }) {
  const members = useApi('GET /api/portal/members')
  const [adding, setAdding] = useState(false)
  const linked = thread.memberId !== null
  const link = async (memberId: number) => {
    await api('PUT /api/portal/messages/:id/member', { id: thread.id, body: { memberId } })
    onDone()
  }
  return (
    <>
      <h2 className="min-w-0 flex-1">
        <SearchMenu
          label={`${whoIs(thread)}. ${linked ? 'Change member' : 'Link to member'}`}
          className="-ml-2 flex max-w-full items-center gap-3 rounded-card py-1 pr-3 pl-2 text-left transition-colors hover:bg-subtle data-popup-open:bg-subtle"
          trigger={
            <>
              <Avatar name={thread.name} memberId={thread.memberId} />
              <span className="min-w-0">
                <span className="block truncate text-xl">{whoIs(thread)}</span>
                {!linked && (
                  <span className="block font-sans text-sm font-normal text-muted">{thread.name ? 'They share this phone' : 'Link to member'}</span>
                )}
              </span>
              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
            </>
          }
          card={thread.member && <MemberCard mobile={thread.mobile} member={thread.member} />}
          request={members}
          empty="No members yet."
          action={{ label: 'Add member', icon: UserRoundPlus, onSelect: () => setAdding(true) }}
          groups={[
            {
              items: (members.data ?? []).map((m) => ({
                value: String(m.id),
                label: m.name,
                detail: m.phone ?? undefined,
                icon: UserRound,
              })),
            },
          ]}
          onChoose={(memberId) => link(Number(memberId))}
        />
      </h2>
      {adding && (
        <SidePanel title="Add member" onClose={() => setAdding(false)}>
          <MemberForm
            phone={formatMobile(thread.mobile)}
            onDone={async (id) => {
              await link(id)
              members.reload()
            }}
          />
        </SidePanel>
      )}
    </>
  )
}

/** Whose job this conversation is, and whether it still needs an answer. */
function Handling({ thread, reload }: { thread: Thread; reload: () => void }) {
  const { error, run } = useAction()
  const assigned = thread.leaders.find((l) => l.id === thread.assignedTo)
  const assign = (userId: number | null) =>
    void run(() => api('PUT /api/portal/messages/:id/assign', { id: thread.id, body: { userId } }).then(reload))
  const newestIn = thread.messages.reduce((newest, m) => (m.direction === 'in' ? Math.max(newest, m.id) : newest), 0)
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-edge px-4 lg:px-6">
      <DropdownMenu
        variant="ghost"
        className="-ml-3"
        trigger={
          <>
            {assigned ? `Assigned to ${assigned.name}` : 'Assign'}
            <ChevronDown aria-hidden className="size-4" />
          </>
        }
        groups={[
          thread.leaders.map((l) => ({ label: l.name, icon: l.id === thread.assignedTo ? Check : UserRound, onSelect: () => assign(l.id) })),
          ...(assigned ? [[{ label: 'Nobody', onSelect: () => assign(null) }]] : []),
        ]}
      />
      <ActionButton
        onAction={() => api('PUT /api/portal/messages/:id/done', { id: thread.id, body: { doneTo: thread.done ? null : newestIn } }).then(reload)}
      >
        {thread.done ? 'Open again' : 'Mark done'}
      </ActionButton>
      {error && (
        <p role="alert" className="w-full pb-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

const headerClass = 'flex min-h-18 items-center gap-3 border-b border-edge px-4 py-2 lg:px-6'
const columnClass = 'mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-6 lg:px-6'
const composerClass = 'mx-auto w-full max-w-3xl px-4 pb-4 lg:px-6'

function Conversation({
  thread,
  stale,
  mode,
  role,
  reload,
  onBack,
}: {
  thread: Thread
  role: Role
  stale: boolean
  mode?: TextingMode
  reload: () => void
  onBack: () => void
}) {
  const { messages, blocked } = thread
  const mayMatch = can(role, 'match_numbers')
  const box = useRef<HTMLDivElement>(null)
  const newest = messages.reduce((id, m) => Math.max(id, m.id), 0)
  const cannot = blocked ? blockedWhy[blocked] : mode === 'off' ? modeNote.off : null

  // Start at the newest text, and follow new ones.
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [newest])

  return (
    <div className="flex h-full flex-col">
      <div className={headerClass}>
        <BackButton onBack={onBack} />
        {mayMatch ? (
          <WhoButton thread={thread} onDone={reload} />
        ) : (
          <h2 className="min-w-0 flex-1">
            <Who thread={thread} />
          </h2>
        )}
        {mayMatch && thread.memberId !== null && (
          <ActionButton
            onAction={() =>
              api('PUT /api/portal/messages/:id/member', { id: thread.id, body: { memberId: null } }).then(reload)
            }
          >
            Wrong person
          </ActionButton>
        )}
      </div>
      <Handling thread={thread} reload={reload} />
      <div
        ref={box}
        role="region"
        aria-label="Texts"
        // Scrolls on its own, so people using a keyboard need to be able to reach it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain -outline-offset-2"
      >
        <ol className={columnClass}>
          {messages.map((message, i) => (
            <Item key={message.id} message={message} before={messages[i - 1]} from={whoIs(thread)} />
          ))}
        </ol>
      </div>
      <div className={composerClass}>
        {stale && (
          <p role="status" className="pb-2 text-sm text-danger">
            We couldn’t check for new texts. We’ll keep trying.
          </p>
        )}
        <Composer
          label={`Text ${thread.name ?? 'them'}`}
          disabled={cannot !== null || !thread.freeform}
          maxLength={MAX_TEXT}
          note={
            cannot ?? (thread.freeform ? (
              <>
                This goes from the {NUMBER_LABELS[thread.group]} number. Texts aren’t private, so don’t ask for or send private details.
                {mode && modeNote[mode] && <span className="block">{modeNote[mode]}</span>}
              </>
            ) : (
              'Leaders can’t write their own texts right now.'
            ))
          }
          onSend={async (body) => {
            await api('POST /api/portal/messages/:id', { id: thread.id, body: { body } })
            reload()
          }}
        />
      </div>
    </div>
  )
}

/** Phones show the list or a conversation, so they need a way back. */
function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <Button
      variant="plain"
      aria-label="All messages"
      className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-subtle lg:hidden"
      onClick={onBack}
    >
      <ArrowLeft aria-hidden className="size-5" />
    </Button>
  )
}

function ConversationSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <div className={headerClass}>
        {/* Holds the back button's place on phones. */}
        <span className="-ml-2 size-11 shrink-0 lg:hidden" />
        <SkeletonBox className="size-11 shrink-0 rounded-full" />
        <p className="font-display text-xl">
          <Skeleton className="w-40" />
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className={columnClass}>
          <SkeletonBox className="h-16 w-3/5 self-end rounded-card" />
          <SkeletonBox className="h-11 w-2/5 rounded-card" />
          <SkeletonBox className="h-11 w-1/2 self-end rounded-card" />
        </div>
      </div>
      <div className={composerClass}>
        <SkeletonBox className="h-14 rounded-card md:h-12" />
        <p className="mt-2 px-4 text-sm text-muted">
          <Skeleton className="w-72" />
        </p>
      </div>
    </div>
  )
}

function OpenThread({
  id,
  mode,
  role,
  onChange,
  onBack,
}: {
  id: number
  mode?: TextingMode
  role: Role
  onChange: () => void
  onBack: () => void
}) {
  const request = useLive(useApi('GET /api/portal/messages/:id', { id }))
  const { data, reload, stale } = request
  // Texts are only loaded while the tab is showing, so having them here means they're being read.
  const newestIn = data?.messages.reduce((newest, m) => (m.direction === 'in' ? Math.max(newest, m.id) : newest), 0)
  useEffect(() => {
    if (!newestIn) return
    // If this fails the dot just stays, and opening it again clears it.
    api('POST /api/portal/messages/:id/read', { id, body: { lastMessageId: newestIn } }).then(onChange, () => {})
  }, [id, newestIn, onChange])
  if (request.error) {
    return (
      <div className="p-4">
        <BackButton onBack={onBack} />
        <LoadError request={request} />
      </div>
    )
  }
  return (
    <Load request={request} skeleton={<ConversationSkeleton />}>
      {(thread) => (
        <Conversation
          thread={thread}
          stale={stale}
          mode={mode}
          role={role}
          onBack={onBack}
          reload={() => {
            reload()
            onChange()
          }}
        />
      )}
    </Load>
  )
}

/** The ward's texts, edge to edge: conversations on the left and the open one beside them. Phones show one or the other. */
export default function Messages({ role }: { role: Role }) {
  const list = useLive(useApi('GET /api/portal/messages'))
  const [params, setParams] = useSearchParams()
  const openId = Number(params.get('thread')) || null
  return (
    <FullPage title="Messages" className="lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[24rem_minmax(0,1fr)]">
      <div className={`h-full min-h-0 min-w-0 flex-col border-edge lg:flex lg:border-r ${openId ? 'hidden' : 'flex'}`}>
        <ThreadList request={list} role={role} openId={openId} onOpen={(id) => setParams({ thread: String(id) })} />
      </div>
      <div className={`h-full min-h-0 min-w-0 ${openId ? '' : 'hidden lg:block'}`}>
        {openId ? (
          <OpenThread
            key={openId}
            id={openId}
            mode={list.data?.mode}
            role={role}
            onChange={list.reload}
            onBack={() => setParams({})}
          />
        ) : (
          <div className="grid h-full place-content-center gap-1 p-6 text-center text-muted">
            <p>Choose a conversation to read it.</p>
            {presidencyOf(role) && <p className="text-sm">You see the texts to and from your presidency’s number.</p>}
            <p className="text-sm">The bishopric and executive secretaries can see every text.</p>
          </div>
        )}
      </div>
    </FullPage>
  )
}
