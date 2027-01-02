import { CalendarDays, HeartHandshake, House, KeyRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isWardSlug, suggestSlug } from '../../shared/wards.ts'
import { Checkbox, Form, LinkCard, Page, TextField } from '../components/ui'
import { api } from '../lib/api'
import { read } from '../lib/forms'
import { DISCLAIMER } from '../../shared/about.ts'

/** What a new ward sees first: its address to share, and what to fill in. */
function Ready({ name, slug }: { name: string; slug: string }) {
  const portal = `/${slug}/portal`
  return (
    <Page title={`${name} is ready`} intro={`Your ward is at ${window.location.host}/${slug}. Members can book there once a leader has hours.`}>
      <div className="grid gap-4">
        <LinkCard reloadDocument to={`${portal}/leaders`} title="Add your leaders" icon={HeartHandshake}>
          Members can book appointments once a leader has hours.
        </LinkCard>
        <LinkCard reloadDocument to={`${portal}/calendar`} title="Add an activity" icon={CalendarDays}>
          Anyone can see your calendar and follow it from their phone.
        </LinkCard>
        <LinkCard reloadDocument to={`${portal}/accounts`} title="Invite other leaders" icon={KeyRound}>
          Give each person their own sign-in.
        </LinkCard>
        <LinkCard reloadDocument to={`/${slug}`} title="See your site" icon={House}>
          It looks like this to everyone in your ward.
        </LinkCard>
      </div>
    </Page>
  )
}

export default function StartWardPage() {
  const [ready, setReady] = useState<{ name: string; slug: string }>()
  const [name, setName] = useState('')
  // Follows the ward's name until someone types their own.
  const [typed, setTyped] = useState<string>()
  const slug = typed ?? suggestSlug(name)

  // The button that leads here can be at the bottom of a long page.
  // The braces matter: scrollTo returns a promise in newer browsers, and React would call it to clean up.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  if (ready) return <Ready {...ready} />
  return (
    <Page back={{ to: '/', label: 'What you get' }} title="Set up your ward" intro="You get a booking link and a ward calendar as soon as you finish this page.">
      <Form
        card
        submitLabel="Set up our ward"
        busyLabel="Setting up…"
        onSave={async (form) => {
          const { text, checked } = read(form)
          const { user } = await api('POST /api/wards', {
            body: {
              slug,
              wardName: text('wardName'),
              stakeName: text('stakeName'),
              city: text('city'),
              address: text('address'),
              sacramentTime: text('sacramentTime'),
              name: text('name'),
              email: text('email'),
              password: text('password'),
              approved: checked('approved'),
            },
          })
          setReady({ name: text('wardName'), slug: user.ward })
          window.scrollTo(0, 0)
        }}
      >
        <TextField label="Ward name" name="wardName" value={name} onChange={(e) => setName(e.target.value)} hint="Like “Provo YSA 172nd Ward”." required />
        <TextField
          label="Web address"
          name="slug"
          value={slug}
          onChange={(e) => setTyped(e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'))}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          hint={isWardSlug(slug) ? `Your ward will be at ${window.location.host}/${slug}.` : 'Words and numbers with a hyphen between them, like “provo-ysa-172”.'}
          required
        />
        <TextField label="Stake name" name="stakeName" required />
        <TextField label="City" name="city" hint="Like “Provo, Utah”." required />
        <TextField label="Where you meet" name="address" hint="The building’s name or address. It’s on your site, with a map." required />
        <TextField label="Sacrament meeting" name="sacramentTime" type="time" hint="Times on the site are Mountain Time." required />
        <TextField label="Your name" name="name" autoComplete="name" required />
        <TextField label="Your email" name="email" type="email" autoComplete="username" required />
        <TextField label="Password" name="password" type="password" autoComplete="new-password" minLength={12} hint="At least 12 characters. You’ll sign in with it as a ward leader." required />
        <Checkbox label="Our bishop knows about this site and agrees to our ward using it." name="approved" required />
      </Form>
      <p className="mt-6 text-sm text-muted">{DISCLAIMER}</p>
    </Page>
  )
}
