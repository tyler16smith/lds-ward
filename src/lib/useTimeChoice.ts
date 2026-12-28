import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { noChoice, type Choose, type TimeChoice } from './timeChoice'

/** Keeps the choice in the browser's history, so Back goes back one step. It isn't in the address, so it isn't in any logs. */
export function useTimeChoice(): [TimeChoice, Choose] {
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const choice = (state as { choice?: TimeChoice } | null)?.choice ?? noChoice
  return [choice, (next, options) => void navigate(pathname + search, { ...options, state: { choice: next } })]
}

/** The same, for a panel over a page, where Back would leave the page. */
export function useLocalTimeChoice(): [TimeChoice, Choose] {
  const [choice, setChoice] = useState(noChoice)
  return [choice, (next) => setChoice(next)]
}

/**
 * When a step replaces the button that was just pressed, moves to the new step's title. Otherwise keyboards and screen
 * readers would start the page over. Put the ref around the steps, and use StepTitle in each.
 */
export function useStepFocus(...picked: unknown[]) {
  const steps = useRef<HTMLDivElement>(null)
  const key = JSON.stringify(picked)
  const last = useRef(key)
  const moved = useRef(false)
  // Runs every time, because the next step's title can come later, once it has loaded.
  useEffect(() => {
    if (last.current !== key) moved.current = true
    last.current = key
    if (!moved.current) return
    const shown = (el: Element) => el.getClientRects().length > 0
    const active = document.activeElement
    if (active && active !== document.body && shown(active)) {
      moved.current = false
      return
    }
    const title = [...(steps.current?.querySelectorAll<HTMLElement>('[data-step]') ?? [])].find(
      (el) => shown(el) && !el.closest('[inert]'),
    )
    if (!title) return
    moved.current = false
    title.focus()
  })
  return steps
}
