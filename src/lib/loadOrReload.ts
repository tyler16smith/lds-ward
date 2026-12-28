const KEY = 'reloaded-for-update'

/** The parts of the browser this needs, so tests can stand in for them. */
export interface Tab {
  navigator: { onLine: boolean }
  sessionStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void }
  location: { reload(): void }
}

/** Reloads the page, unless that was just tried or can't help. Says whether it did. */
function reloadOnce(tab: Tab) {
  if (!tab.navigator.onLine) return false
  try {
    if (Date.now() - Number(tab.sessionStorage.getItem(KEY)) < 60_000) return false
    tab.sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Without storage, nothing would stop it from reloading forever.
    return false
  }
  tab.location.reload()
  return true
}

/**
 * Downloads part of the site. Each deployment renames these files and removes the old ones, so a tab that was
 * already open asks for one that's gone. Reloading gets the new version, at the address they were going to.
 */
export async function loadOrReload<T>(load: () => Promise<T>, tab: Tab): Promise<T> {
  try {
    return await load()
  } catch (error) {
    // Never finishes, so the spinner stays until the page reloads.
    if (reloadOnce(tab)) return new Promise<T>(() => {})
    throw error
  }
}
