import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync('src/index.css', 'utf8')
// The front page's dark mode changes some of the colors.
const darkCss = css.slice(css.indexOf(':root:has([data-dark-mode])'))
const color = (name: string) => {
  if (name === 'white') return '#ffffff'
  const [, mode, plain] = /^(dark )?(.*)$/.exec(name)!
  const find = (from: string) => new RegExp(`--color-${plain}: (#[0-9a-f]{6});`).exec(from)?.[1]
  const value = (mode && find(darkCss)) || find(css)
  if (!value) throw new Error(`No color called ${name}`)
  return value
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [low, high] = [luminance(color(a)), luminance(color(b))].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

const pale = ['white', 'canvas', 'subtle']

// 4.5 is the WCAG AA minimum for normal text.
it.each(['ink', 'muted', 'primary', 'pine', 'danger', 'gold-deep'])('%s text is readable on pale backgrounds', (text) => {
  for (const background of pale) expect(contrast(text, background), background).toBeGreaterThanOrEqual(4.5)
})

it.each(['primary', 'navy', 'pine', 'danger', 'org-institute', 'org-activities', 'org-temple', 'org-churchwide', 'org-quorum'])(
  'white text is readable on %s',
  (background) => expect(contrast('white', background)).toBeGreaterThanOrEqual(4.5),
)

it('gold is readable on navy', () => expect(contrast('gold', 'navy')).toBeGreaterThanOrEqual(4.5))

// 3 is the WCAG AA minimum for the edges of controls.
it('empty checkboxes and switches are visible', () => {
  for (const background of pale) expect(contrast('line', background), background).toBeGreaterThanOrEqual(3)
})

it.each(['ink', 'muted', 'pine', 'danger', 'gold-deep'])('%s text is readable in dark mode', (text) => {
  for (const background of ['canvas', 'surface', 'subtle']) {
    expect(contrast(`dark ${text}`, `dark ${background}`), background).toBeGreaterThanOrEqual(4.5)
  }
})

it('buttons and booked names are readable in dark mode', () => {
  expect(contrast('white', 'dark primary')).toBeGreaterThanOrEqual(4.5)
  expect(contrast('dark canvas', 'dark pine')).toBeGreaterThanOrEqual(4.5)
})
