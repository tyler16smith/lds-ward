import { asc, eq, isNotNull, or } from 'drizzle-orm'
import type { Hono } from 'hono'
import { approveTextingInput, askTextingInput, phoneCodeInput, phoneInput, reportInput, textChoicesInput, textsInput } from '../../shared/inputs.ts'
import { formatMobile, NUMBER_GROUPS, contactName, toMobile } from '../../shared/texting.ts'
import { contactsPath } from '../../shared/wards.ts'
import { after } from '../after.ts'
import { db } from '../db.ts'
import { conflict, notFound, only, unavailable } from '../http.ts'
import { checkCode, forgetPhone, mustHavePhone, phoneOf, sendCode } from '../phones.ts'
import { limit, type Limit } from '../rate-limit.ts'
import { leaderRoute, publicRoute, rawRoute } from '../route.ts'
import { recentTexts, report, tellOwnerOfReport } from '../safety.ts'
import { settings, wards } from '../schema.ts'
import { leave, otherWards, saveChoices, signUp, signupCounts, signupFor } from '../signups.ts'
import { canText, numbersFor, textingMode } from '../sms.ts'
import { setOptOut, stoppedGroups } from '../texting.ts'
import { smsNameOf, wardAt, type Ward } from '../ward.ts'

/** The texts page, where someone shows a phone is theirs and chooses what it gets. And which wards may text at all. */

const ok = { ok: true } as const

// Each one texts someone or guesses at a code. server/phones.ts also counts by phone.
const CODE_LIMIT: Limit = { max: 20, minutes: 10 }
const REPORT_LIMIT: Limit = { max: 5, minutes: 24 * 60 }

/** Refuses a phone we couldn't text anyway: the ward can't, or the real site is only being tested. */
function mustText(ward: Ward, mobile: string) {
  if (!canText(ward, mobile)) throw unavailable('Texts aren’t on for this ward yet.')
}

export function registerTextRoutes(app: Hono) {
  publicRoute(app, 'GET /api/texts', {}, async ({ c, ward }) => {
    const mobile = await phoneOf(c)
    const mode = textingMode(ward)
    if (!mobile) return { mode, me: null }
    const [signup, others, stopped, numbers, recent] = await Promise.all([
      signupFor(ward, mobile),
      otherWards(ward, mobile),
      stoppedGroups(mobile),
      numbersFor(ward),
      recentTexts(ward, mobile),
    ])
    return {
      mode,
      me: {
        phone: formatMobile(mobile),
        signedUp: signup !== null,
        otherWards: others,
        offGroups: signup?.offGroups ?? [],
        offCategories: signup?.offCategories ?? [],
        stopped: NUMBER_GROUPS.filter((g) => stopped.includes(g)).map((group) => {
          const number = numbers.find((n) => n.group === group)?.number
          return { group, number: number ? formatMobile(number) : null }
        }),
        contacts: numbers.length > 0,
        recent,
      },
    }
  })

  // The answer is the same whether or not we texted it, so nobody learns who replied STOP.
  publicRoute(app, 'POST /api/texts/code', { input: phoneInput, limit: CODE_LIMIT }, async ({ c, body, ward }) => {
    const mobile = toMobile(body.phone)!
    mustText(ward, mobile)
    return { code: await sendCode(c, mobile) }
  })
  publicRoute(app, 'POST /api/texts/verify', { input: phoneCodeInput, limit: CODE_LIMIT }, async ({ c, body }) => {
    await checkCode(c, toMobile(body.phone)!, body.code)
    return ok
  })
  publicRoute(app, 'POST /api/texts/agree', { input: textsInput }, async ({ c, body, ward }) => {
    const mobile = await mustHavePhone(c)
    mustText(ward, mobile)
    await signUp(ward, mobile, body.moved)
    return ok
  })
  publicRoute(app, 'PUT /api/texts', { input: textChoicesInput }, async ({ c, body, ward }) => {
    only(await saveChoices(ward, await mustHavePhone(c), { offGroups: [...new Set(body.offGroups)], offCategories: [...new Set(body.offCategories)] }), 'You aren’t signed up for this ward’s texts.')
    return ok
  })
  // Like replying STOP to all four, so it covers every ward, and only START brings each one back.
  publicRoute(app, 'POST /api/texts/stop', {}, async ({ c }) => {
    const mobile = await mustHavePhone(c)
    const now = new Date()
    for (const group of NUMBER_GROUPS) await setOptOut(group, mobile, true, now)
    return ok
  })
  publicRoute(app, 'POST /api/texts/leave', {}, async ({ c, ward }) => {
    await leave(ward, await mustHavePhone(c))
    return ok
  })
  publicRoute(app, 'POST /api/texts/report', { input: reportInput }, async ({ c, body, ward }) => {
    const mobile = await mustHavePhone(c)
    await limit('text-report', mobile, REPORT_LIMIT)
    if (!(await report(ward, mobile, body))) throw notFound('We couldn’t find that text.')
    after('Telling the owner', () => tellOwnerOfReport(ward))
    return ok
  })
  publicRoute(app, 'POST /api/texts/signout', {}, async ({ c }) => {
    await forgetPhone(c)
    return ok
  })

  // A contact card for each number, for a phone to save. A link can't do that with JSON.
  rawRoute(app, `GET ${contactsPath(':ward')}`, 'Nothing. It’s the ward’s numbers', () => {}, async (c) => {
    const ward = await wardAt(c.req.param('ward') ?? '')
    const numbers = ward.texting ? await numbersFor(ward) : []
    if (numbers.length === 0) throw notFound('This ward doesn’t have numbers yet.')
    const plain = (text: string) => text.replace(/([\\,;])/g, '\\$1').replace(/\s+/g, ' ')
    const cards = numbers.map(({ group, number }) => {
      const name = plain(contactName(smsNameOf(ward), group))
      return ['BEGIN:VCARD', 'VERSION:3.0', `N:;${name};;;`, `FN:${name}`, `TEL;TYPE=CELL:${number}`, 'END:VCARD', ''].join('\r\n')
    })
    return c.body(cards.join(''), 200, {
      'Content-Type': 'text/vcard; charset=utf-8',
      'Content-Disposition': 'attachment; filename="ward-numbers.vcf"',
      'Cache-Control': 'public, max-age=300',
    })
  })

  // Asking to text

  leaderRoute(app, 'GET /api/portal/texting', 'settings', {}, async ({ ward }) => {
    const [row] = await db.select({ wanted: wards.smsNameWanted }).from(wards).where(eq(wards.id, ward.id))
    return { texting: ward.texting, smsName: ward.smsName, wanted: row.wanted }
  })
  leaderRoute(app, 'POST /api/portal/texting', 'settings', { input: askTextingInput }, async ({ body, ward }) => {
    if (ward.texting && body.smsName === ward.smsName) throw conflict('Your texts already use that name.')
    await db.update(wards).set({ smsNameWanted: body.smsName }).where(eq(wards.id, ward.id))
    return ok
  })

  // Only the site's owner gets here, and it's about every ward, so these don't keep to one.
  leaderRoute(app, 'GET /api/portal/text-wards', 'text_wards', {}, async () => {
    const rows = await db
      .select({
        id: wards.id,
        slug: wards.slug,
        name: settings.wardName,
        stake: settings.stakeName,
        city: settings.city,
        texting: wards.texting,
        smsName: wards.smsName,
        wanted: wards.smsNameWanted,
      })
      .from(wards)
      .innerJoin(settings, eq(settings.id, wards.id))
      .where(or(eq(wards.texting, true), isNotNull(wards.smsNameWanted), isNotNull(wards.smsName)))
      .orderBy(asc(settings.wardName), asc(wards.id))
    const people = await signupCounts(rows.map((r) => r.id))
    return rows.map((row) => ({ ...row, people: people.get(row.id) ?? 0 }))
  })
  leaderRoute(app, 'PUT /api/portal/text-wards/:id', 'text_wards', { input: approveTextingInput }, async ({ id, body }) => {
    // People choose between wards by this name, so no two share one.
    const same = await db.select({ id: wards.id, name: wards.smsName }).from(wards).where(isNotNull(wards.smsName))
    if (same.some((w) => w.id !== id && w.name?.toLowerCase() === body.smsName.toLowerCase())) {
      throw conflict('Another ward’s texts already use that name.')
    }
    only(
      await db
        .update(wards)
        .set({ texting: body.texting, smsName: body.smsName, smsNameWanted: null })
        .where(eq(wards.id, id))
        .returning({ id: wards.id }),
    )
    return ok
  })
}
