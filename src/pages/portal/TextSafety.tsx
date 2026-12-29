import type { PauseInput } from '../../../shared/inputs.ts'
import { DAY_LIMITS, NUMBER_GROUPS, NUMBER_LABELS, REPORT_REASONS } from '../../../shared/texting.ts'
import { ActionButton, Badge, ConfirmButton, EmptyState, List, ListItem, Load, PanelButton, SkeletonList } from '../../components/ui'
import { api, type Response } from '../../lib/api'
import { formatInstant } from '../../lib/dates'
import { useApi } from '../../lib/useApi'
import Section from './Section'

type Safety = Response<'GET /api/portal/text-safety'>
type Ward = Safety['wards'][number]
type Report = Safety['reports'][number]

const HELD = 'Nothing new goes out, and texts that are waiting stay where they are. They go once you resume, if they aren’t too late.'
const SPIKES = { failed: 'Many failed', stopped: 'Many stopped' }

function PauseButton({ name, paused, which, onDone }: { name: string; paused: boolean; which: (paused: boolean) => PauseInput; onDone: () => void }) {
  const save = async (value: boolean) => {
    await api('PUT /api/portal/text-pauses', { body: which(value) })
    onDone()
  }
  if (paused) {
    return (
      <ActionButton variant="secondary" onAction={() => save(false)}>
        Resume
      </ActionButton>
    )
  }
  return <ConfirmButton label="Pause" title={`Pause ${name}?`} detail={HELD} cancelLabel="Keep sending" onConfirm={() => save(true)} />
}

const Name = ({ children, paused, spikes = [] }: { children: string; paused: boolean; spikes?: Ward['spikes'] }) => (
  <span className="flex flex-wrap items-center gap-2">
    {children}
    {paused && <Badge tone="solid">Paused</Badge>}
    {spikes.map((spike) => (
      <Badge key={spike} tone="outline" dot="bg-danger">
        {SPIKES[spike]}
      </Badge>
    ))}
  </span>
)

function Leaders({ ward, onDone }: { ward: Ward; onDone: () => void }) {
  if (ward.leaders.length === 0) return <EmptyState>Nobody here can text.</EmptyState>
  return (
    <List>
      {ward.leaders.map((leader) => (
        <ListItem
          key={leader.id}
          title={<Name paused={leader.paused}>{leader.name}</Name>}
          detail={`${leader.sent} sent today`}
          actions={
            <PauseButton
              name={`texts from ${leader.name}`}
              paused={leader.paused}
              which={(paused) => ({ what: 'leader', wardId: ward.id, userId: leader.id, paused })}
              onDone={onDone}
            />
          }
        />
      ))}
    </List>
  )
}

function ReportItem({ report, onDone }: { report: Report; onDone: () => void }) {
  const { text, leader } = report
  return (
    <ListItem
      title={
        <span className="flex flex-wrap items-center gap-2">
          {REPORT_REASONS[report.reason]}
          {report.done && <Badge>Done</Badge>}
        </span>
      }
      detail={`${report.wardName} · ${formatInstant(report.at)}`}
      actions={
        <ActionButton
          onAction={async () => {
            await api('PUT /api/portal/text-reports/:id', { id: report.id, body: { done: !report.done } })
            onDone()
          }}
        >
          {report.done ? 'Open again' : 'Mark done'}
        </ActionButton>
      }
    >
      <div className="mt-3 grid gap-3 text-sm">
        {report.note && <p className="break-words whitespace-pre-line">{report.note}</p>}
        {text ? (
          <div className="rounded-field bg-subtle p-3">
            <p className="break-words whitespace-pre-line">{text.body}</p>
            <p className="mt-2 text-muted">
              {[leader?.name ?? 'Sent by the site', text.group && NUMBER_LABELS[text.group], text.at && formatInstant(text.at)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        ) : (
          <p className="text-muted">They didn’t say which text, or it has been deleted.</p>
        )}
      </div>
    </ListItem>
  )
}

/** Only the site's owner sees this: what's paused, how each ward's texts are going, and what members report. */
export default function TextSafety() {
  const request = useApi('GET /api/portal/text-safety')
  const { reload } = request
  return (
    <Section
      title="Texting safety"
      intro={`Pause texts, and see how they’re going. Each leader can send ${DAY_LIMITS.leader} texts in 24 hours, and each ward ${DAY_LIMITS.ward.toLocaleString('en-US')}.`}
    >
      <section className="grid gap-3">
        <h2 className="text-2xl">Reports</h2>
        <Load request={request} skeleton={<SkeletonList rows={1} />}>
          {({ reports }) =>
            reports.length === 0 ? (
              <EmptyState>Nobody has reported a text.</EmptyState>
            ) : (
              <List>
                {reports.map((report) => (
                  <ReportItem key={report.id} report={report} onDone={reload} />
                ))}
              </List>
            )
          }
        </Load>
      </section>
      <section className="grid gap-3">
        <h2 className="text-2xl">Every ward</h2>
        <Load request={request} skeleton={<SkeletonList rows={5} />}>
          {({ everything, groups }) => (
            <List>
              <ListItem
                title={<Name paused={everything}>All texts</Name>}
                detail="Codes, reminders and alerts too"
                actions={<PauseButton name="all texts" paused={everything} which={(paused) => ({ what: 'everything', paused })} onDone={reload} />}
              />
              {NUMBER_GROUPS.map((group) => (
                <ListItem
                  key={group}
                  title={<Name paused={groups.includes(group)}>{`${NUMBER_LABELS[group]} number`}</Name>}
                  actions={
                    <PauseButton
                      name={`the ${NUMBER_LABELS[group]} number`}
                      paused={groups.includes(group)}
                      which={(paused) => ({ what: 'number', group, paused })}
                      onDone={reload}
                    />
                  }
                />
              ))}
            </List>
          )}
        </Load>
      </section>
      <section className="grid gap-3">
        <h2 className="text-2xl">Wards, last 24 hours</h2>
        <Load request={request} skeleton={<SkeletonList rows={2} />}>
          {({ wards }) =>
            wards.length === 0 ? (
              <EmptyState>No ward can text yet.</EmptyState>
            ) : (
              <List>
                {wards.map((ward) => (
                  <ListItem
                    key={ward.id}
                    title={
                      <Name paused={ward.paused} spikes={ward.spikes}>
                        {ward.name}
                      </Name>
                    }
                    detail={`${ward.sent} sent · ${ward.failed} failed · ${ward.stopped} ${ward.stopped === 1 ? 'person' : 'people'} stopped`}
                    actions={
                      <>
                        <PanelButton variant="ghost" label="Leaders" title={`Leaders in ${ward.name}`}>
                          <Leaders ward={ward} onDone={reload} />
                        </PanelButton>
                        <PauseButton
                          name={`texts from ${ward.name}`}
                          paused={ward.paused}
                          which={(paused) => ({ what: 'ward', wardId: ward.id, paused })}
                          onDone={reload}
                        />
                      </>
                    }
                  />
                ))}
              </List>
            )
          }
        </Load>
      </section>
    </Section>
  )
}
