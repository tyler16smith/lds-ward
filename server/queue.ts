import { sendDueAlerts } from './alerts.ts'
import { serviceMode } from './sms.ts'
import { sendDueTexts } from './texting.ts'

const TIME_LIMIT = 4 * 60 * 1000

/**
 * Sends reminders, retries and alerts that are due. It runs every 10 minutes, and each run that reads the
 * database keeps it awake for a while, which costs money. So while texting is off, it doesn't.
 */
export async function sendWaiting() {
  if (serviceMode() === 'off') return { texts: 0, alerts: 0 }
  const texts = await sendDueTexts(Date.now() + TIME_LIMIT)
  return { texts, alerts: await sendDueAlerts() }
}
