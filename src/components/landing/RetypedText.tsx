import { ArrowUp } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { useReducedMotion } from '../../lib/useReducedMotion'
import { Button } from '../ui'

const START = 'Hey John, please pick a time that works for you '
// Examples of what a leader might write. The site's own templates leave the reason out (see shared/outreach.ts).
const templates = [
  { name: 'Tithing settlement', words: 'for tithing settlement' },
  { name: 'Ministering interview', words: 'for a ministering interview' },
  { name: 'Temple recommend', words: 'for a temple recommend interview' },
  { name: 'Meet with the bishop', words: 'to meet with the bishop' },
]

const REST = 2600
const PAUSE = 300

/** A text being written, whose reason is deleted and typed again for each template. Choosing a template stays on it. */
export default function RetypedText() {
  const still = useReducedMotion()
  const [chosen, setChosen] = useState(0)
  const [held, setHeld] = useState(false)
  const [erasing, setErasing] = useState(false)
  const [typed, setTyped] = useState(templates[0].words)
  const target = templates[chosen].words
  const shown = still ? target : typed
  // "for " can stay when the next reason starts with it too.
  const erased = shown === '' || (shown === 'for ' && target.startsWith(shown))

  function choose(next: number) {
    setChosen(next)
    setErasing(true)
  }

  // One step at a time: delete the reason, wait a moment, type the next one, then rest.
  useEffect(() => {
    if (still) return
    const done = !erasing && typed === target
    if (done && held) return
    const timer = setTimeout(
      () => {
        if (done) choose((chosen + 1) % templates.length)
        else if (!erasing) setTyped(target.slice(0, typed.length + 1))
        else if (erased) setErasing(false)
        else setTyped(typed.slice(0, -1))
      },
      done ? REST : !erasing ? 38 : erased ? PAUSE : 14,
    )
    return () => clearTimeout(timer)
  }, [still, held, erasing, typed, target, chosen, erased])

  return (
    <div className="w-full">
      <div className="relative mx-auto max-w-[39rem] rounded-[2rem] border border-edge bg-white py-4 dark:bg-surface dark:text-white pr-20 pl-6 text-left font-system text-xl leading-snug text-black shadow-lg shadow-black/5 md:py-5 md:pr-24 md:pl-8 md:text-[1.625rem]">
        <p className="sr-only">
          {START}
          {target}
        </p>
        {/* Every message sits in the same spot, so the box is as tall as the longest and never moves the page. */}
        <div aria-hidden className="grid">
          {templates.map(({ name, words }) => (
            <p key={name} className="invisible col-start-1 row-start-1">
              {START}
              {words}
            </p>
          ))}
          <p className="col-start-1 row-start-1">
            {START}
            {shown}
            {!still && <span className="ml-px inline-block h-[1.1em] w-0.5 translate-y-[0.2em] bg-send" />}
          </p>
        </div>
        <span aria-hidden className="absolute right-2.5 bottom-2.5 grid h-10 w-14 place-items-center rounded-full bg-send text-white md:h-12 md:w-16">
          <ArrowUp strokeWidth={2.75} className="size-6 md:size-7" />
        </span>
      </div>
      <div role="group" aria-label="Message templates" className="mx-auto mt-4 flex max-w-64 flex-wrap items-center justify-center gap-x-1.5 text-xs text-line md:max-w-none">
        {templates.map(({ name }, i) => (
          <Fragment key={name}>
            {/* Phones show two on each line, so the dot between the lines goes. */}
            {i > 0 && (
              <span aria-hidden className={i === 2 ? 'max-md:hidden' : ''}>
                ⋅
              </span>
            )}
            <Button
              variant="plain"
              className="py-1.5 transition-colors hover:text-ink aria-pressed:text-ink"
              aria-pressed={i === chosen}
              onClick={() => {
                // Choosing the one it's staying on lets it move again.
                setHeld(!(held && i === chosen))
                if (i !== chosen) choose(i)
              }}
            >
              {name}
            </Button>
          </Fragment>
        ))}
      </div>
    </div>
  )
}
