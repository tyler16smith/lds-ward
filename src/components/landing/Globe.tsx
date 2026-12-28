import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../../lib/useReducedMotion'
import { cities, coasts } from './places'

/** A point in space, where the globe's surface is 1 from the middle. */
type Spot = { x: number; y: number; z: number }
/** A text on its way from one city to another. Its path is worked out once, and turns with the globe. */
type Ping = { path: Spot[]; age: number; trip: number }

const clamp = (n: number) => Math.max(0, Math.min(1, n))
const RAD = Math.PI / 180
const PIECES = 24
/** How much of its path a text's tail covers. */
const TAIL = 0.22
/** Seconds for the ring where a text lands, and for its path to fade. */
const LANDING = 0.9
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]

const spot = ([longitude, latitude]: readonly [number, number]): Spot => ({
  x: Math.cos(latitude * RAD) * Math.cos(longitude * RAD),
  y: Math.cos(latitude * RAD) * Math.sin(longitude * RAD),
  z: Math.sin(latitude * RAD),
})
const angle = (a: Spot, b: Spot) => Math.acos(Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))

function onLand(x: number, y: number) {
  return coasts.some((coast) => {
    let inside = false
    coast.forEach(([x1, y1], i) => {
      const [x2, y2] = coast[(i || coast.length) - 1]
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside
    })
    return inside
  })
}

/** Even rows of dots that fill in the land, with this many degrees between them. */
function landDots(gap: number) {
  const dots: Spot[] = []
  for (let row = 0; row * gap < 82; row++) {
    const y = row * gap
    const across = gap / Math.cos(y * RAD)
    // Every other row is shifted, so they don't line up into stripes.
    for (let x = -180 + ((row % 2) / 2) * across; x < 180; x += across) if (onLand(x, y)) dots.push(spot([x, y]))
  }
  return dots
}

const citySpots = cities.map(spot)

/** The shortest way over the globe, rising a little off the ground in the middle. */
function pathBetween(a: Spot, b: Spot) {
  const far = angle(a, b)
  return Array.from({ length: PIECES + 1 }, (_, i) => {
    const t = i / PIECES
    const from = Math.sin((1 - t) * far) / Math.sin(far)
    const to = Math.sin(t * far) / Math.sin(far)
    const up = 1 + far * 0.09 * Math.sin(t * Math.PI)
    return { x: (a.x * from + b.x * to) * up, y: (a.y * from + b.y * to) * up, z: (a.z * from + b.z * to) * up }
  })
}

/** Runs the drawing until the function it returns is called. */
function start(canvas: HTMLCanvasElement, still: boolean) {
  const pen = canvas.getContext('2d')
  if (!pen) return
  let land: Spot[] = []
  let colors = { edge: '', line: '', send: '' }
  let width = 0
  let height = 0
  let radius = 0
  let globe = { x: 0, y: 0 }
  let tilt = 0
  // How the globe is turned right now, worked out once for each frame.
  let turned = { sin: 0, cos: 1, leanSin: 0, leanCos: 1 }
  let pings: Ping[] = []
  let nextPing = 0
  let pointer: { x: number; y: number } | null = null
  // Where the mouse is from the middle, from -1 to 1, a little behind.
  let look = { x: 0, y: 0 }
  let time = 0
  let last = 0
  let frame = 0

  function readColors() {
    const style = getComputedStyle(document.documentElement)
    const color = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
    colors = { edge: color('edge'), line: color('line'), send: color('send') }
  }

  function turn() {
    // The ground follows the mouse, as if it were pushing it.
    const middle = (-97 - look.x * 20) * RAD
    const lean = tilt + look.y * 7 * RAD
    turned = { sin: Math.sin(middle), cos: Math.cos(middle), leanSin: Math.sin(lean), leanCos: Math.cos(lean) }
  }

  /** Where a spot is on the screen, and how plainly it can be seen. It's 0 on the far side. */
  function place(s: Spot) {
    const out = s.x * turned.cos + s.y * turned.sin
    const x = globe.x + radius * (s.y * turned.cos - s.x * turned.sin)
    const y = globe.y - radius * (turned.leanCos * s.z - turned.leanSin * out)
    const toward = turned.leanSin * s.z + turned.leanCos * out
    return { x, y, shown: clamp(toward * 4) * clamp((height - y) / (height * 0.12)) }
  }

  function sendPing() {
    const seen = citySpots.filter((city) => {
      const { x, shown } = place(city)
      return shown > 0.4 && x > 0 && x < width
    })
    const from = pick(seen)
    if (!from) return
    // Mostly short trips, so it looks like neighbors and not flights.
    const longest = (Math.random() < 0.75 ? 16 : 32) * RAD
    const to = pick(seen.filter((city) => city !== from && angle(from, city) < longest))
    if (to) pings.push({ path: pathBetween(from, to), age: 0, trip: 1 + angle(from, to) * 1.8 })
  }

  function step(seconds: number) {
    time += seconds
    // With no mouse around, it sways by itself.
    const goal = pointer
      ? { x: (pointer.x / width) * 2 - 1, y: ((pointer.y - canvas.getBoundingClientRect().top) / height) * 2 - 1 }
      : { x: 0.35 * Math.sin(time * 0.15), y: 0 }
    const ease = 1 - Math.exp(-seconds * (pointer ? 3 : 1))
    look = { x: look.x + (goal.x - look.x) * ease, y: look.y + (goal.y - look.y) * ease }
    turn()

    for (const ping of pings) ping.age += seconds
    pings = pings.filter((p) => p.age < p.trip + LANDING)
    nextPing -= seconds
    if (nextPing > 0) return
    nextPing = (width < 768 ? 0.11 : 0.05) * (0.5 + Math.random())
    sendPing()
  }

  function draw() {
    if (!pen) return
    pen.clearRect(0, 0, width, height)
    // It clears out with the first scroll, before the lines below are drawn.
    const scrolled = still ? 1 : clamp(1 + canvas.getBoundingClientRect().top / (height * 0.25))
    if (!scrolled) return
    pen.lineCap = 'round'

    pen.globalAlpha = scrolled
    pen.strokeStyle = colors.edge
    pen.lineWidth = 1.5
    pen.beginPath()
    pen.arc(globe.x, globe.y, radius, 0, Math.PI * 2)
    pen.stroke()

    pen.fillStyle = colors.line
    for (const s of land) {
      const { x, y, shown } = place(s)
      if (!shown || x < 0 || x > width) continue
      pen.globalAlpha = shown * 0.5 * scrolled
      pen.beginPath()
      pen.arc(x, y, 1, 0, Math.PI * 2)
      pen.fill()
    }

    pen.fillStyle = pen.strokeStyle = colors.send
    for (const { path, age, trip } of pings) {
      const points = path.map(place)
      const t = age / trip
      // Slow to leave and slow to land.
      const head = t < 1 ? t * t * (3 - 2 * t) : 1 + (age - trip) / LANDING
      const landed = clamp(head - 1)
      pen.lineWidth = 1.1
      for (let i = 0; i < PIECES; i++) {
        const [p, q] = [points[i], points[i + 1]]
        const behind = head - i / PIECES
        if (behind <= 0) break
        // The path stays faintly behind it for a moment, so together they make a network.
        const alpha = 0.12 * (1 - landed) + 0.5 * clamp(1 - behind / TAIL)
        pen.globalAlpha = alpha * Math.min(p.shown, q.shown) * scrolled
        const part = Math.min(1, behind * PIECES)
        pen.beginPath()
        pen.moveTo(p.x, p.y)
        pen.lineTo(p.x + (q.x - p.x) * part, p.y + (q.y - p.y) * part)
        pen.stroke()
      }
      const [from, to] = [points[0], points[PIECES]]
      if (t < 1) {
        const i = Math.min(PIECES - 1, Math.floor(head * PIECES))
        const [p, q] = [points[i], points[i + 1]]
        const part = head * PIECES - i
        pen.globalAlpha = 0.8 * Math.min(p.shown, q.shown) * scrolled
        pen.beginPath()
        pen.arc(p.x + (q.x - p.x) * part, p.y + (q.y - p.y) * part, 2, 0, Math.PI * 2)
        pen.fill()
      }
      pen.globalAlpha = 0.7 * clamp(1 - t * 1.5) * from.shown * scrolled
      pen.beginPath()
      pen.arc(from.x, from.y, 1.5, 0, Math.PI * 2)
      pen.fill()
      if (!landed) continue
      pen.globalAlpha = 0.7 * (1 - landed) * to.shown * scrolled
      pen.beginPath()
      pen.arc(to.x, to.y, 1.5, 0, Math.PI * 2)
      pen.fill()
      pen.lineWidth = 1
      pen.beginPath()
      // Flattened, because it lies on the ground.
      pen.ellipse(to.x, to.y, 2 + landed * 7, 1 + landed * 4, 0, 0, Math.PI * 2)
      pen.stroke()
    }
  }

  function tick(now: number) {
    // After a pause, pick up where it left off instead of jumping ahead.
    step(Math.max(0.001, Math.min(0.04, (now - last) / 1000)))
    last = now
    draw()
    frame = requestAnimationFrame(tick)
  }

  function resize() {
    const first = width === 0
    const wider = canvas.clientWidth !== width
    width = canvas.clientWidth
    height = canvas.clientHeight
    const scale = Math.min(window.devicePixelRatio, 2)
    canvas.width = width * scale
    canvas.height = height * scale
    pen?.setTransform(scale, 0, 0, scale, 0, 0)
    radius = Math.max(width * 0.7, 430)
    // About as far apart on every screen.
    if (wider) land = landDots(Math.max(0.75, 540 / radius))
    // The horizon, under the words.
    const horizon = height * (width < 768 ? 0.79 : 0.7)
    globe = { x: width / 2, y: horizon + radius }
    // Turned so the Gulf of Mexico is at the bottom of the screen, whatever its size.
    tilt = 25 * RAD - Math.asin((horizon + radius - height) / radius)
    turn()
    // Let it get going before anyone sees it.
    if (first) for (let i = 0; i < 100; i++) step(0.03)
    draw()
  }

  const onMove = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY }
  }
  const onLeave = () => {
    pointer = null
  }
  // A finger that lifts or starts scrolling lets go of it. A mouse button doesn't.
  const onLift = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') pointer = null
  }
  const onScheme = () => {
    readColors()
    draw()
  }

  readColors()
  const scheme = matchMedia('(prefers-color-scheme: dark)')
  scheme.addEventListener('change', onScheme)
  const sizes = new ResizeObserver(resize)
  sizes.observe(canvas)
  // It only runs while it's on screen.
  const watch = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame)
    if (!entry.isIntersecting) return
    last = performance.now()
    frame = requestAnimationFrame(tick)
  })
  if (!still) {
    watch.observe(canvas)
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onLift)
    window.addEventListener('pointercancel', onLift)
    document.documentElement.addEventListener('pointerleave', onLeave)
  }
  return () => {
    cancelAnimationFrame(frame)
    scheme.removeEventListener('change', onScheme)
    sizes.disconnect()
    watch.disconnect()
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onLift)
    window.removeEventListener('pointercancel', onLift)
    document.documentElement.removeEventListener('pointerleave', onLeave)
  }
}

/** A quiet globe behind the first screen, with texts going between cities. The mouse turns it. For people who ask for less motion, it's a picture. */
export default function Globe() {
  const ref = useRef<HTMLCanvasElement>(null)
  const still = useReducedMotion()
  useEffect(() => (ref.current ? start(ref.current, still) : undefined), [still])
  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-svh w-full motion-safe:animate-fade-in" />
}
