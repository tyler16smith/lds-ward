import { DISCLAIMER } from '../shared/about.ts'

/**
 * The one design every email uses: a pale page, the ward's name at the top, a white card, and one button.
 * Tables and inline styles, because that's what every mail app shows the same. The plain text says the same words.
 */
export type EmailContent = {
  /** Shown large above the card. */
  heading: string
  paragraphs: string[]
  action: { href: string; label: string }
  /** Small print under the card: why they got it. */
  footer: string
}

// The site's colors, from src/index.css, which mail apps can't read.
const PAGE = '#f7f7f5'
const CARD = '#ffffff'
const EDGE = '#e4e4e1'
const INK = '#18181b'
const MUTED = '#5f636b'
const PRIMARY = '#1e3348'
const SANS = `'Source Sans 3',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`
const DISPLAY = `'Fraunces',Georgia,serif`
const FONTS = 'https://fonts.googleapis.com/css2?family=Fraunces:wght@700&family=Source+Sans+3:wght@400;600&display=swap'

// For mail apps that ask, like Apple Mail. Gmail darkens the light one its own way.
const CSS = `:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (prefers-color-scheme:dark){
.page{background:#0b0d11!important}
.card{background:#14171d!important;border-color:#2a2f37!important}
.ink{color:#f1f1ef!important}
.muted{color:#a0a5ae!important}
.fill{background:#2f6bd0!important}
.link{color:#8fb4f5!important}
}
@media (max-width:480px){.card{padding:24px 18px!important}}`

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export function emailHtml({ heading, paragraphs, action, footer }: EmailContent) {
  const href = escape(action.href)
  const body = paragraphs
    .map((text) => `<p class="ink" style="margin:0 0 16px;font-size:16px;line-height:25px;color:${INK}">${escape(text)}</p>`)
    .join('\n')
  const small = (text: string) => `<p class="muted" style="margin:0 0 8px;font-size:13px;line-height:19px;color:${MUTED}">${escape(text)}</p>`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><link href="${escape(FONTS)}" rel="stylesheet"><style>${CSS}</style><title>${escape(heading)}</title></head>
<body class="page" style="margin:0;padding:0;background:${PAGE};font-family:${SANS};-webkit-text-size-adjust:100%">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="page" style="background:${PAGE};font-family:${SANS}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td align="center" style="padding:0 4px 24px"><p class="ink" style="margin:0;font-family:${DISPLAY};font-size:24px;line-height:32px;font-weight:700;color:${INK}">${escape(heading)}</p></td></tr>
<tr><td class="card" style="background:${CARD};border:1px solid ${EDGE};border-radius:16px;padding:32px">
${body}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px"><tr><td class="fill" style="border-radius:12px;background:${PRIMARY}"><a href="${href}" style="display:inline-block;padding:12px 20px;font-size:16px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px">${escape(action.label)}</a></td></tr></table>
<p class="muted" style="margin:20px 0 0;font-size:13px;line-height:20px;color:${MUTED}">Button not working? Paste this link into your browser:<br><a class="link" href="${href}" style="color:${PRIMARY};word-break:break-all">${href}</a></p>
</td></tr>
<tr><td style="padding:16px 4px 0">${small(footer)}${small(DISCLAIMER)}</td></tr>
</table>
</td></tr></table>
</body></html>`
}

export const emailText = ({ paragraphs, action, footer }: EmailContent) =>
  [...paragraphs, `${action.label}: ${action.href}`, footer, DISCLAIMER].join('\n\n')
