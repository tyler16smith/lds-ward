import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useReducedMotion } from '../../lib/useReducedMotion'

const clamp = (n: number) => Math.max(0, Math.min(1, n))

/** How far someone has scrolled through an element, from 0 to 1. It starts with their first scroll and ends just before the element lets go. */
function useScrollProgress(ref: RefObject<HTMLElement | null>, still: boolean) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    if (still) return
    let frame = 0
    const measure = () => {
      frame = 0
      if (!ref.current) return
      const { top, height } = ref.current.getBoundingClientRect()
      const page = top + window.scrollY
      const start = Math.max(0, page - window.innerHeight * 0.8)
      const end = page + (height - window.innerHeight) * 0.85
      setProgress(clamp((window.scrollY - start) / (end - start)))
    }
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [ref, still])
  return still ? 1 : progress
}

type Shape = { width: number; height: number; names: string[]; edge: number; people: number; card: number; radius: number }

const wide: Shape = { width: 1000, height: 600, names: ['John', 'Emma', 'Luis', 'Sarah', 'Ben', 'Mia', 'Noah'], edge: 70, people: 230, card: 430, radius: 30 }
const narrow: Shape = { width: 360, height: 520, names: ['John', 'Emma', 'Luis', 'Sarah', 'Ben'], edge: 34, people: 190, card: 356, radius: 24 }

/** One line. A dot with a soft ring runs along its end while it's being drawn. */
function Line({ d, drawn, className }: { d: string; drawn: number; className: string }) {
  if (drawn === 0) return null
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} pathLength={1} strokeWidth={1.5} strokeDasharray="1 1" strokeDashoffset={1 - drawn} className={className} />
      {/* A dash with almost no length and round ends is a dot, and the browser works out where it goes. */}
      {drawn < 1 &&
        [
          { size: 11, color: 'stroke-send/15' },
          { size: 5, color: 'stroke-send' },
        ].map(({ size, color }) => (
          <path key={size} d={d} pathLength={1} strokeWidth={size} strokeDasharray="0.0001 2" strokeDashoffset={-drawn} className={color} />
        ))}
    </g>
  )
}

function Drawing({ shape, progress, className }: { shape: Shape; progress: number; className: string }) {
  const { width, height, names, edge, people, card, radius } = shape
  const center = width / 2
  const middle = (names.length - 1) / 2
  const nodes = names.map((name, i) => {
    const x = edge + (i * (width - edge * 2)) / (names.length - 1)
    // The outside people sit a little higher, so the row curves like the lines do.
    const y = people - Math.abs(i - middle) * 14
    // The middle goes first and the edges follow.
    const wait = Math.abs(i - middle) * 0.025
    return { name, x, y, out: clamp((progress - 0.02 - wait) / 0.36), back: clamp((progress - 0.5 - wait) / 0.34) }
  })
  const booked = nodes.filter((n) => n.back === 1).length
  const cardWidth = 300
  const left = center - cardWidth / 2

  return (
    // It stays against the top, where the lines leave the message.
    <svg aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMin meet" className={`min-h-0 w-full select-none ${className}`}>
      {nodes.map(({ name, x, y, out, back }) => (
        <g key={name}>
          <Line d={`M${center} 0 C${center} ${y * 0.6} ${x} ${y * 0.3} ${x} ${y - radius}`} drawn={out} className="stroke-line/50" />
          <Line
            d={`M${x} ${y + radius} C${x} ${y + radius + (card - y) * 0.55} ${center} ${card - (card - y) * 0.45} ${center} ${card}`}
            drawn={back}
            className="stroke-pine/50"
          />
        </g>
      ))}
      {nodes.map(({ name, x, y, out, back }) => (
        <g key={name} opacity={clamp((out - 0.75) * 4)} textAnchor="middle">
          <circle cx={x} cy={y} r={radius} strokeWidth={1.5} className={`transition-colors duration-300 ${back === 1 ? 'fill-pine stroke-pine' : 'fill-white stroke-line dark:fill-surface'}`} />
          <text x={x} y={y + 5} fontSize={15} className={`font-semibold transition-colors duration-300 ${back === 1 ? 'fill-white dark:fill-canvas' : 'fill-ink'}`}>
            {name}
          </text>
        </g>
      ))}
      <g opacity={clamp((progress - 0.45) / 0.2)} textAnchor="middle">
        <rect x={left} y={card} width={cardWidth} height={150} rx={20} className="fill-white stroke-edge dark:fill-surface" />
        <text x={center} y={card + 36} fontSize={20} className="fill-ink font-display">
          Choose a time
        </text>
        {['1:00 PM', '1:30 PM', '2:00 PM'].map((time, i) => {
          const picked = i === 1 && booked > 0
          return (
            <g key={time}>
              <rect
                x={left + 18 + i * 90}
                y={card + 56}
                width={84}
                height={38}
                rx={11}
                className={`transition-colors duration-300 ${picked ? 'fill-send stroke-send' : 'fill-white stroke-edge dark:fill-surface'}`}
              />
              <text x={left + 60 + i * 90} y={card + 80} fontSize={15} className={`transition-colors duration-300 ${picked ? 'fill-white' : 'fill-ink'}`}>
                {time}
              </text>
            </g>
          )
        })}
        <text x={center} y={card + 126} fontSize={15} className={booked > 0 ? 'fill-pine font-semibold' : 'fill-muted'}>
          {booked} of {names.length} booked
        </text>
      </g>
    </svg>
  )
}

/**
 * One text going out to everyone, and everyone booking on one page. It holds still while someone scrolls through it.
 * Put it right under the message, with no space between, because the lines start at its top edge.
 */
export default function FanOut({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const progress = useScrollProgress(ref, useReducedMotion())
  return (
    <section ref={ref} className="motion-safe:h-[260svh]">
      <div className="mx-auto flex max-w-5xl flex-col items-center gap-6 px-4 pb-10 motion-safe:sticky motion-safe:top-0 motion-safe:h-svh">
        <Drawing shape={wide} progress={progress} className="flex-1 max-md:hidden" />
        <Drawing shape={narrow} progress={progress} className="flex-1 md:hidden" />
        <div className="shrink-0 text-center">{children}</div>
      </div>
    </section>
  )
}
