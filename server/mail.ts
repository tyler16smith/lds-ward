import { APP_NAME } from '../shared/about.ts'
import { emailHtml, emailText, type EmailContent } from './email-layout.ts'
import { appUrl, stage } from './host.ts'
import { badRequest, unavailable } from './http.ts'

/** Sends email through Resend. Docs: https://resend.com/docs/api-reference/emails/send-email */

const env = (name: string) => process.env[name]?.trim() || null

/** `pretend` prints the email in the terminal, on a developer's own computer. A preview never emails anyone. */
export function mailMode(): 'on' | 'pretend' | 'off' {
  const ready = env('RESEND_API_KEY') && env('MAIL_FROM') && appUrl()
  if (stage() === 'preview') return 'off'
  if (ready) return 'on'
  return stage() === 'local' ? 'pretend' : 'off'
}

/** Addresses nobody can have, like the ones in made-up data. Sending to them hurts how our real email is treated. */
const MADE_UP = /(\.(example|test|invalid|localhost)|[@.]example\.(com|net|org))$/i

export const NO_MAIL = 'Email isn’t set up for this site yet. They can still sign in with Google.'

export async function sendMail({ to, subject, content }: { to: string; subject: string; content: EmailContent }) {
  const mode = mailMode()
  if (mode === 'off') throw unavailable(NO_MAIL)
  if (mode === 'pretend') {
    console.log(`\nEmail to ${to}, not really sent\n${subject}\n\n${emailText(content)}\n`)
    return
  }
  if (MADE_UP.test(to)) throw badRequest('That isn’t a real email address.')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `${APP_NAME} <${env('MAIL_FROM')}>`,
      to: [to],
      subject,
      html: emailHtml(content),
      text: emailText(content),
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null)
  if (res?.ok) {
    await res.body?.cancel()
    return
  }
  // Only Resend's name for the problem. Its message can quote the address.
  const body = (await res?.json().catch(() => null)) as { name?: unknown } | null | undefined
  const name = typeof body?.name === 'string' && /^[a-z_]{1,64}$/.test(body.name) ? body.name : 'no answer'
  console.error(`Resend refused an email: ${res?.status ?? ''} ${name}`)
  throw unavailable('We couldn’t send that email. Please try again in a few minutes.')
}
