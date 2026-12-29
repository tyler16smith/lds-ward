import { useState } from 'react'
import { APP_NAME } from '../../shared/about.ts'
import {
  ADULT_CONSENT,
  CATEGORY_LABELS,
  CATEGORY_NOTES,
  NUMBER_GROUPS,
  NUMBER_LABELS,
  NUMBER_NOTES,
  REPORT_REASONS,
  type ReportReason,
  TEXT_CATEGORIES,
  textConsent,
  WHO_READS,
} from '../../shared/texting.ts'
import { contactsPath } from '../../shared/wards.ts'
import { ActionButton, ArrowLink, Button, ButtonLink, Card, Checkbox, ConfirmButton, Form, Load, Notice, Page, PanelButton, SkeletonBox, SkeletonText, Switch, TextArea, TextField } from '../components/ui'
import { Select } from '../components/ui/dropdowns'
import { api, type Response } from '../lib/api'
import { formatInstant } from '../lib/dates'
import { read } from '../lib/forms'
import { useSiteRequest } from '../lib/site'
import { useApi } from '../lib/useApi'
import { wardSlug } from '../lib/ward'

type Me = NonNullable<Response<'GET /api/texts'>['me']>

/** Shows that a phone is theirs, with a code we text to it. */
function PhoneForm({ onDone }: { onDone: () => void }) {
  const [sent, setSent] = useState<{ phone: string; code: string | null } | null>(null)
  if (!sent) {
    return (
      // The keys keep the phone from being left in the box for the code.
      <Form
        key="phone"
        card
        submitLabel="Text me a code"
        busyLabel="Sending…"
        onSave={async (form) => {
          const phone = read(form).text('phone')
          const { code } = await api('POST /api/texts/code', { body: { phone } })
          setSent({ phone, code })
        }}
      >
        <h2 className="text-2xl">Your phone</h2>
        <TextField
          label="Mobile number"
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          hint={`We’ll text you one code from the ${APP_NAME}, to check that it’s yours. Message and data rates may apply.`}
        />
      </Form>
    )
  }
  return (
    <Form
      key="code"
      card
      submitLabel="Continue"
      busyLabel="Checking…"
      onSave={async (form) => {
        await api('POST /api/texts/verify', { body: { phone: sent.phone, code: read(form).text('code') } })
        onDone()
      }}
    >
      <h2 className="text-2xl">Enter your code</h2>
      <TextField label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
      {sent.code && <Notice>Nothing is texted here. The code is {sent.code}.</Notice>}
      <p className="text-sm text-muted">
        Sent to {sent.phone}. If it doesn’t come in a minute, you may have replied STOP to the Ward number before. Text START to
        that number, then ask for a new code.
      </p>
      <div className="-ml-3">
        <Button variant="ghost" onClick={() => setSent(null)}>
          Use another number
        </Button>
      </div>
    </Form>
  )
}

function AgreeForm({ me, wardName, onDone }: { me: Me; wardName: string; onDone: () => void }) {
  const agree = async (moved: boolean) => {
    await api('POST /api/texts/agree', { body: { agreed: true, adult: true, moved } })
    onDone()
  }
  // They already checked both boxes in their other ward, so one tap is enough, with the words right above it.
  if (me.otherWards.length > 0) {
    const others = me.otherWards.join(' and ')
    return (
      <Card className="grid gap-4">
        <h2 className="text-2xl">Get texts from the {wardName}?</h2>
        <p>You get texts from {others} now.</p>
        <p>{textConsent(wardName)}</p>
        <p>{ADULT_CONSENT}</p>
        <p className="text-sm text-muted">{WHO_READS}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton variant="primary" onAction={() => agree(true)}>
            I agree, and I’ve moved here
          </ActionButton>
          <ActionButton variant="secondary" onAction={() => agree(false)}>
            I agree, and I’m in both
          </ActionButton>
        </div>
      </Card>
    )
  }
  return (
    <Form card submitLabel="Get texts" busyLabel="Signing up…" onSave={() => agree(false)}>
      <h2 className="text-2xl">Get texts from the {wardName}</h2>
      <Checkbox label={textConsent(wardName)} name="agreed" required />
      <Checkbox label={ADULT_CONSENT} name="adult" required />
      <p className="text-sm text-muted">{WHO_READS}</p>
    </Form>
  )
}

function Choices({ me, onDone }: { me: Me; onDone: () => void }) {
  const [saved, setSaved] = useState(false)
  return (
    <Form
      card
      submitLabel="Save choices"
      onSave={async (form) => {
        setSaved(false)
        const { checked } = read(form)
        await api('PUT /api/texts', {
          body: {
            offGroups: NUMBER_GROUPS.filter((g) => !checked(g)),
            offCategories: TEXT_CATEGORIES.filter((c) => !checked(c)),
          },
        })
        setSaved(true)
        onDone()
      }}
    >
      <h2 className="text-2xl">What you get</h2>
      <div>
        <h3 className="text-lg">From</h3>
        {NUMBER_GROUPS.map((group) => (
          <div key={group} className="border-b border-edge py-1 last:border-0">
            <Switch label={NUMBER_LABELS[group]} name={group} defaultChecked={!me.offGroups.includes(group)} />
            <p className="-mt-2 mb-2 text-sm text-muted">Sends {NUMBER_NOTES[group]}.</p>
          </div>
        ))}
      </div>
      <div>
        <h3 className="text-lg">About</h3>
        {TEXT_CATEGORIES.map((category) => (
          <div key={category} className="border-b border-edge py-1 last:border-0">
            <Switch label={CATEGORY_LABELS[category]} name={category} defaultChecked={!me.offCategories.includes(category)} />
            {CATEGORY_NOTES[category] && <p className="-mt-2 mb-2 text-sm text-muted">{CATEGORY_NOTES[category]}</p>}
          </div>
        ))}
      </div>
      {saved && <Notice tone="success">Saved.</Notice>}
    </Form>
  )
}

function SignedUp({ me, wardName, reload }: { me: Me; wardName: string; reload: () => void }) {
  return (
    <>
      <Notice tone="success">
        <p>You’re signed up for texts from the {wardName}.</p>
      </Notice>
      {me.contacts && (
        <div>
          <p>Save our numbers, so you know who’s texting.</p>
          <ButtonLink className="mt-3" href={contactsPath(wardSlug!)}>
            Save all four contacts
          </ButtonLink>
        </div>
      )}
      <Choices me={me} onDone={reload} />
    </>
  )
}

function Stopped({ me }: { me: Me }) {
  if (me.stopped.length === 0) return null
  return (
    <Notice>
      <p>You stopped texts from these numbers. To get them again, text START to each one from your phone.</p>
      <ul className="mt-2 list-disc pl-5">
        {me.stopped.map(({ group, number }) => (
          <li key={group}>
            {NUMBER_LABELS[group]}
            {number && `, ${number}`}
          </li>
        ))}
      </ul>
    </Notice>
  )
}

const NOT_LISTED = 'none'

/** Goes to the site's owner, not the ward, because it can be about a leader. */
function ReportForm({ me, onDone }: { me: Me; onDone: () => void }) {
  return (
    <Form
      submitLabel="Send report"
      busyLabel="Sending…"
      onSave={async (form) => {
        const { text, choice } = read(form)
        const messageId = text('text') === NOT_LISTED ? null : Number(text('text'))
        await api('POST /api/texts/report', { body: { messageId, reason: choice<ReportReason>('reason'), note: text('note') } })
        onDone()
      }}
    >
      <p>This goes to the person who runs this site. They’ll see the text and what you write here. Your ward’s leaders won’t.</p>
      <Select
        label="Which text"
        name="text"
        options={[
          ...me.recent.map(({ id, group, at }) => ({ value: String(id), label: `${NUMBER_LABELS[group]}, ${formatInstant(at)}` })),
          { value: NOT_LISTED, label: 'It isn’t listed' },
        ]}
      />
      <Select
        label="What was wrong"
        name="reason"
        options={Object.entries(REPORT_REASONS).map(([value, label]) => ({ value, label }))}
      />
      <TextArea label="What happened" name="note" maxLength={1000} />
    </Form>
  )
}

function ReportText({ me }: { me: Me }) {
  const [sent, setSent] = useState(false)
  return (
    <>
      {sent && <Notice tone="success">Thank you. We got your report.</Notice>}
      <div className="-ml-3">
        <PanelButton variant="ghost" label="Report a text">
          <ReportForm me={me} onDone={() => setSent(true)} />
        </PanelButton>
      </div>
    </>
  )
}

function TextsSkeleton() {
  return <SkeletonBox className="h-56 w-full rounded-card" />
}

/** Where members sign up for texts, choose what they get, and stop them. Nobody else can sign them up. */
export default function TextsPage() {
  const site = useSiteRequest()
  const request = useApi('GET /api/texts')
  const { reload } = request
  const wardName = site.data?.wardName
  return (
    <Page title="Texts" intro="Hear about appointments and activities from your ward. Only you can sign yourself up." back={{ to: '/welcome', label: 'New here?' }}>
      <div className="grid gap-6">
        <Load request={request} skeleton={<TextsSkeleton />}>
          {({ mode, me }) =>
            me ? (
              <div className="grid gap-6">
                <Stopped me={me} />
                {wardName &&
                  (me.signedUp ? (
                    <SignedUp me={me} wardName={wardName} reload={reload} />
                  ) : mode === 'off' ? (
                    <Notice>This ward doesn’t send texts yet.</Notice>
                  ) : (
                    <AgreeForm me={me} wardName={wardName} onDone={reload} />
                  ))}
                <ReportText me={me} />
                <div>
                  <p className="text-sm text-muted">Signed in with {me.phone}.</p>
                  <div className="-ml-3 flex flex-wrap items-center gap-2">
                    <ActionButton onAction={() => api('POST /api/texts/signout').then(reload)}>Use another phone</ActionButton>
                    {me.signedUp && (
                      <ConfirmButton
                        label="Leave this ward’s texts"
                        title={`Leave texts from the ${wardName ?? 'ward'}?`}
                        detail="You won’t get texts from this ward, and its leaders can’t answer yours. You can sign up again here."
                        cancelLabel="Stay"
                        onConfirm={() => api('POST /api/texts/leave').then(reload)}
                      />
                    )}
                    {me.stopped.length < NUMBER_GROUPS.length && (
                      <ConfirmButton
                        label="Stop all texts"
                        title="Stop all texts?"
                        detail="This stops all four numbers, in every ward. To get them again, you have to text START to each number."
                        cancelLabel="Keep them"
                        onConfirm={() => api('POST /api/texts/stop').then(reload)}
                      />
                    )}
                  </div>
                </div>
              </div>
            ) : mode === 'off' ? (
              <Notice>This ward doesn’t send texts yet. When it does, you can sign up here.</Notice>
            ) : (
              <div className="grid gap-6">
                {mode === 'test' && <Notice>Texts are still being tested, so only a few phones can sign up.</Notice>}
                <PhoneForm onDone={reload} />
              </div>
            )
          }
        </Load>
        {/* Always here, even before someone enters a phone, so anyone can read what they'd agree to. */}
        {!request.data?.me && (
          <section>
            <h2 className="text-2xl">What you’ll agree to</h2>
            <p className="mt-2">{wardName ? textConsent(wardName) : <SkeletonText lines={5} />}</p>
            <p className="mt-2">{ADULT_CONSENT}</p>
            <p className="mt-2 text-sm text-muted">{WHO_READS}</p>
          </section>
        )}
        <div className="-ml-3 flex flex-wrap">
          <ArrowLink to="/terms">Terms of use</ArrowLink>
          <ArrowLink to="/privacy">Privacy policy</ArrowLink>
        </div>
      </div>
    </Page>
  )
}
