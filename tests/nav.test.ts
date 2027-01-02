import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ROLES } from '../shared/permissions.ts'
import { FIRST_WARD, isWardSlug, OLD_PAGES } from '../shared/wards.ts'
import { leaderMenu, memberMenu } from '../src/lib/nav.ts'

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  redirects: { source: string; destination: string; permanent: boolean }[]
  headers: { source: string }[]
}
const app = readFileSync('src/App.tsx', 'utf8')
const routes = [...app.matchAll(/<Route path="([^"]+)" element=\{<(\w+)/g)].map(([, path, element]) => ({ path, element }))
const inMenus = [...memberMenu, ...leaderMenu({ role: 'bishopric', texting: true })].flatMap((group) =>
  group.items.flatMap((item) => [item.to, ...(item.also ?? [])]),
)

it('every menu item leads to a page', () => {
  const paths = routes.map((route) => route.path)
  for (const to of inMenus) expect(paths).toContain(to.startsWith('/portal/') ? '/portal/:section?' : to)
})

// A page nobody can find is a mistake. Add it to a menu, or to another item's `also`.
it('every page belongs to a menu', () => {
  const elsewhere = ['/b/:token', '/password', '/terms', '/privacy', '/design', '/portal/:section?', '*']
  for (const { path, element } of routes) {
    if (element !== 'Navigate' && !elsewhere.includes(path)) expect(inMenus).toContain(path)
  }
})

it('leaders only see what their role may open', () => {
  const labels = (role: (typeof ROLES)[number], texting = true) => leaderMenu({ role, texting }).flatMap((g) => g.items.map((i) => i.label))
  expect(labels('bishopric')).toContain('Appointments')
  expect(labels('clerk')).not.toContain('Appointments')
  expect(labels('clerk')).not.toContain('Messages')
  expect(labels('secretary')).toEqual([
    'To review',
    'Messages',
    'Text a list',
    'Calendar',
    'Announcements',
    'Sunday programs',
    'Appointments',
    'Schedules',
    'Members',
    'Home evening',
    'Birthdays',
    'Name That Face',
    'Your text alerts',
    'Your calendar',
    'Your password',
  ])
  expect(labels('clerk')).not.toContain('Portal accounts')
  for (const role of ['elders_quorum', 'relief_society'] as const) {
    expect(labels(role)).toEqual(['Messages', 'Text a list', 'Appointments', 'Schedules', 'Your text alerts', 'Your calendar', 'Your password'])
  }
  // A ward without a number has nothing to do on the texting pages.
  expect(labels('elders_quorum', false)).toEqual(['Appointments', 'Schedules', 'Your calendar', 'Your password'])
  expect(labels('activities')).toEqual([
    'To review',
    'Calendar',
    'Announcements',
    'Photos',
    'Signups',
    'Your password',
  ])
})

// Texts, calendars and bookmarks from before there were several wards have addresses without one.
// Pages added since then never had one: list them here.
const NEW_PAGES: string[] = ['/texts', '/password']

it('every page has a redirect from its old address', () => {
  for (const { path } of routes) {
    // The front page finds the ward itself, and the design page isn't on the real site.
    if (['/', '/design', '*', ...NEW_PAGES].includes(path)) continue
    const old = path === '/portal/:section?' ? ['/portal', '/portal/:section'] : [path]
    for (const source of old) {
      expect(vercel.redirects).toContainEqual({ source, destination: `/${FIRST_WARD}${source}`, permanent: false })
    }
  }
})

it('the site knows the same old addresses, for links that aren’t typed exactly', () => {
  const pages = vercel.redirects.map(({ source }) => source.split('/')[1]).filter((page) => !page.includes('.'))
  expect([...new Set(pages)].sort()).toEqual([...OLD_PAGES].sort())
})

it('no page could be mistaken for a ward', () => {
  for (const { path } of routes) expect(isWardSlug(path.split('/')[1] ?? '')).toBe(false)
})

it('booking links never tell another site where someone came from', () => {
  expect(vercel.headers.map((rule) => rule.source)).toEqual(['/(.*)', '/b/(.*)', '/s/(.*)', '/:ward/b/(.*)'])
})

const outside = [...readFileSync('src/OutsideWard.tsx', 'utf8').matchAll(/<Route path="([^"]+)"/g)].map(([, path]) => path)

it('pages outside a ward are never hidden by an old address or mistaken for a ward', () => {
  expect(outside).toEqual(['/', '/start', '/texts', '/ended', '*'])
  // The demo has no router around it, so src/main.tsx picks it instead.
  expect(readFileSync('src/main.tsx', 'utf8')).toContain('isDemo ?')
  for (const path of [...outside, '/demo']) {
    const first = path.split('/')[1] ?? ''
    expect(OLD_PAGES).not.toContain(first)
    expect(isWardSlug(first)).toBe(false)
  }
})
