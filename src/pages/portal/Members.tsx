import { useState } from 'react'
import { can, type Role } from '../../../shared/permissions.ts'
import {
  NO_TEXT_REASONS,
  ORGANIZATION_LABELS,
  ORGANIZATIONS,
  whyNoText,
  type NoTextReason,
  type Organization,
} from '../../../shared/texting.ts'
import { wardDate } from '../../../shared/time.ts'
import { Button, ConfirmButton, EmptyState, List, ListItem, Load, MediaButton, Notice, PanelButton, Skeleton, SkeletonList, TextField } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { formatBirthday, formatDate } from '../../lib/dates'
import { useApi } from '../../lib/useApi'
import { Filter } from './Filter'
import { ImportMembers } from './ImportMembers'
import { MemberForm } from './MemberForm'
import Section from './Section'

type Member = Response<'GET /api/portal/members'>[number]

/** Who to show. "none" means no organization yet. */
type Group = 'all' | Organization | 'none'
/** "ok" means we can text them. */
type Texting = 'all' | 'ok' | NoTextReason
type Called = 'all' | 'yes' | 'no'

function textingLine(member: Member) {
  const reason = whyNoText(member)
  if (reason) return `Can’t be texted: ${NO_TEXT_REASONS[reason]}`
  const how = member.textConsentSource === 'survey' ? 'on the survey' : `recorded by ${member.consentRecordedBy ?? 'a leader'}`
  return `Agreed to texts ${formatDate(wardDate(new Date(member.textConsentAt!)), { weekday: undefined, year: 'numeric' })}, ${how}`
}

function MemberList({ members, search, reload }: { members: Member[]; search: string; reload: () => void }) {
  const [group, setGroup] = useState<Group>('all')
  const [texting, setTexting] = useState<Texting>('all')
  const [called, setCalled] = useState<Called>('all')

  const inGroup = (m: Member, which: Group) => which === 'all' || (m.organization ?? 'none') === which
  const hasTexting = (m: Member, which: Texting) => which === 'all' || (whyNoText(m) ?? 'ok') === which
  const isCalled = (m: Member, which: Called) => which === 'all' || (m.callings.length > 0 ? 'yes' : 'no') === which
  const grouped = members.filter((m) => inGroup(m, group))
  const shown = grouped.filter(
    (m) => hasTexting(m, texting) && isCalled(m, called) && m.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <>
      <div className="grid gap-3">
        <Filter<Group>
          label="Organization"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'all' as const, label: 'Everyone' },
            ...ORGANIZATIONS.map((value) => ({ value, label: ORGANIZATION_LABELS[value] })),
            { value: 'none' as const, label: 'No organization' },
          ].map((o) => ({ ...o, count: members.filter((m) => inGroup(m, o.value)).length }))}
        />
        <Filter<Texting>
          label="Texting"
          value={texting}
          onChange={setTexting}
          options={[
            { value: 'all' as const, label: 'Any texting' },
            { value: 'ok' as const, label: 'Can be texted' },
            ...(Object.keys(NO_TEXT_REASONS) as NoTextReason[]).map((value) => ({ value, label: NO_TEXT_REASONS[value] })),
          ].map((o) => ({ ...o, count: grouped.filter((m) => isCalled(m, called) && hasTexting(m, o.value)).length }))}
        />
        <Filter<Called>
          label="Callings"
          value={called}
          onChange={setCalled}
          options={[
            { value: 'all' as const, label: 'Any calling' },
            { value: 'yes' as const, label: 'Has a calling' },
            { value: 'no' as const, label: 'No calling' },
          ].map((o) => ({ ...o, count: grouped.filter((m) => hasTexting(m, texting) && isCalled(m, o.value)).length }))}
        />
      </div>
      {shown.length === 0 && <EmptyState>No members match.</EmptyState>}
      {shown.length > 0 && (
        <List>
          {shown.map((member) => (
            <ListItem
              key={member.id}
              title={
                <span className="flex items-center gap-3">
                  {member.photoUrl && (
                    <MediaButton
                      items={[{ src: member.photoUrl, alt: `Photo of ${member.name}`, caption: member.name }]}
                      className="size-10 shrink-0 rounded-full"
                    />
                  )}
                  {member.name}
                </span>
              }
              detail={
                <>
                  <span className="block">
                    {[
                      member.callings.join(', '),
                      member.organization && ORGANIZATION_LABELS[member.organization],
                      member.phone,
                      member.email,
                      member.birthday && formatBirthday(member.birthday),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span className="block">{textingLine(member)}</span>
                </>
              }
              edit={{
                title: `Edit ${member.name}`,
                form: <MemberForm member={member} onDone={reload} />,
              }}
              actions={
                <ConfirmButton
                  label="Delete"
                  title={`Delete ${member.name}?`}
                  detail="This also deletes their survey answers, photo and texts, and leaves their callings vacant. It can’t be undone."
                  onConfirm={async () => {
                    await api('DELETE /api/portal/members/:id', { id: member.id })
                    reload()
                  }}
                />
              }
            />
          ))}
        </List>
      )}
    </>
  )
}

function MembersSkeleton() {
  return (
    <>
      <div className="grid gap-3">
        {[4, 5, 3].map((chips) => (
          <div key={chips} className="flex flex-wrap gap-2">
            {Array.from({ length: chips }, (_, i) => (
              <Button key={i} variant="chip" disabled>
                <Skeleton className="w-24" />
              </Button>
            ))}
          </div>
        ))}
      </div>
      <SkeletonList
        rows={8}
        detail={
          <>
            <span className="block">
              <Skeleton className="w-64" />
            </span>
            <span className="block">
              <Skeleton className="w-48" />
            </span>
          </>
        }
        actions={<Skeleton className="w-24" />}
      />
    </>
  )
}

export default function Members({ role }: { role: Role }) {
  const request = useApi('GET /api/portal/members')
  const [search, setSearch] = useState('')
  const { reload } = request
  const [imported, setImported] = useState('')
  return (
    <Section
      title="Members"
      add={{ label: 'Add member', form: <MemberForm onDone={reload} /> }}
      actions={
        <PanelButton label="Import CSV" title="Import members" variant="secondary">
          <ImportMembers
            request={request}
            mayCall={can(role, 'leaders')}
            onDone={(message) => {
              setImported(message)
              reload()
            }}
          />
        </PanelButton>
      }
    >
      {imported && <Notice tone="success">{imported}</Notice>}
      {!request.error && request.data?.length !== 0 && (
        <TextField label="Search by name" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      )}
      <Load request={request} skeleton={<MembersSkeleton />}>
        {(members) =>
          members.length === 0 ? (
            <EmptyState>No members yet. Add or import them here, or add them from ward surveys as they come in.</EmptyState>
          ) : (
            <MemberList members={members} search={search} reload={reload} />
          )
        }
      </Load>
    </Section>
  )
}
