import { useRef, useState } from 'react'

/** Runs a save or delete, tracking errors and ignoring double clicks. */
export function useAction() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  /** Resolves to true if the action worked. */
  async function run(action: () => Promise<unknown>) {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError('')
    try {
      await action()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return { busy, error, run }
}
