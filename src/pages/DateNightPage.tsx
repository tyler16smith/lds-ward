import JoinPost from '../components/JoinPost'
import ManageNotice from '../components/ManageNotice'
import { Button, Card, EmptyState, Form, Load, Page, PanelButton, Skeleton, TextArea, TextField } from '../components/ui'
import { Select } from '../components/ui/dropdowns'
import { api } from '../lib/api'
import { read } from '../lib/forms'
import { useApi } from '../lib/useApi'
import { useManageLink } from '../lib/useManageLink'

function NightsSkeleton() {
  return (
    <div className="grid gap-4">
      {[1, 2].map((post) => (
        <Card key={post}>
          <p className="font-display text-2xl">
            <Skeleton className="w-52" />
          </p>
          <p className="mt-1">
            <Skeleton className="w-64" />
          </p>
          <p className="mt-3 text-sm text-pine">
            <Skeleton className="w-36" />
          </p>
          <div className="mt-3">
            <Button variant="secondary" disabled>
              <Skeleton className="w-8" />
            </Button>
          </div>
        </Card>
      ))}
    </div>
  )
}

function PlanDateNight({ onDone }: { onDone: (post: { id: number; manageToken: string }) => void }) {
  return (
    <Form
      submitLabel="Post date night"
      onSave={async (form) => {
        const { text, number } = read(form)
        const post = await api('POST /api/datenight', {
          body: {
            host: text('host'),
            activity: text('activity'),
            guySpots: number('guySpots') ?? 0,
            girlSpots: number('girlSpots') ?? 0,
            meetAt: text('meetAt'),
            pickup: text('pickup'),
            notes: text('notes'),
          },
        })
        onDone(post)
      }}
    >
      <p className="text-muted">This page is public, so don’t post a home address.</p>
      <TextField label="Your name" name="host" autoComplete="name" required />
      <TextField label="Activity" name="activity" required />
      <TextField label="Spots for guys" name="guySpots" type="number" min={0} max={100} defaultValue={2} required />
      <TextField label="Spots for girls" name="girlSpots" type="number" min={0} max={100} defaultValue={2} required />
      <TextField label="When and where to meet" name="meetAt" required />
      <TextField label="Pickup notes" name="pickup" />
      <TextArea label="Anything else" name="notes" />
    </Form>
  )
}

export default function DateNightPage() {
  const request = useApi('GET /api/datenight')
  const { managed, manage, stop } = useManageLink()
  const mine = managed && request.data?.find((night) => night.id === managed.id)

  return (
    <Page
      title="Date nights"
      intro="Join a group date, or plan one."
      back={{ to: '/activities', label: 'Activities' }}
      action={
        <PanelButton label="Plan a date night">
          <PlanDateNight
            onDone={(post) => {
              request.reload()
              manage(post)
            }}
          />
        </PanelButton>
      }
    >
      {managed && mine && (
        <ManageNotice
          name={mine.activity}
          onRemove={async () => {
            await api('DELETE /api/datenight/:id', { id: managed.id, query: { token: managed.token } })
            stop()
            request.reload()
          }}
        />
      )}
      <Load request={request} skeleton={<NightsSkeleton />}>
        {(nights) => (
          <div className="grid gap-4">
            {nights.length === 0 && <EmptyState>No date nights are posted yet. Plan the first one.</EmptyState>}
            {nights.map((night) => {
              const open = [
                { value: 'guy', label: 'Guy', left: night.guySpots - night.guysJoined },
                { value: 'girl', label: 'Girl', left: night.girlSpots - night.girlsJoined },
              ].filter((spot) => spot.left > 0)
              return (
                <Card key={night.id}>
                  <h2 className="text-2xl">{night.activity}</h2>
                  <p className="mt-1">
                    Hosted by {night.host} · Meet at {night.meetAt}
                  </p>
                  {night.pickup && <p className="mt-1 text-sm text-muted">Pickup: {night.pickup}</p>}
                  {night.notes && <p className="mt-1 text-sm whitespace-pre-line text-muted">{night.notes}</p>}
                  <p className="mt-3 text-sm font-semibold text-pine">
                    {night.guysJoined} of {night.guySpots} guys · {night.girlsJoined} of {night.girlSpots} girls
                  </p>
                  <div className="mt-3">
                    <JoinPost
                      label="Join"
                      title={`Join ${night.activity}`}
                      full={open.length === 0}
                      onJoin={async (form) => {
                        const { text, choice } = read(form)
                        await api('POST /api/datenight/:id/join', {
                          id: night.id,
                          body: { name: text('name'), gender: choice<'guy' | 'girl'>('gender') },
                        })
                        request.reload()
                      }}
                    >
                      <Select
                        label="Spot"
                        name="gender"
                        options={open.map((s) => ({ value: s.value, label: `${s.label} (${s.left} open)` }))}
                      />
                    </JoinPost>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </Load>
    </Page>
  )
}
