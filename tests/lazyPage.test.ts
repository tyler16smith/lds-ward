import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadOrReload, type Tab } from '../src/lib/loadOrReload.ts'

const gone = () => Promise.reject(new Error('Failed to fetch dynamically imported module'))

function openTab() {
  const saved = new Map<string, string>()
  const reload = vi.fn()
  const tab: Tab = {
    navigator: { onLine: true },
    sessionStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => void saved.set(key, value),
    },
    location: { reload },
  }
  return { tab, reload }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('a page that downloads doesn’t reload', async () => {
  const { tab, reload } = openTab()
  await expect(loadOrReload(async () => 'page', tab)).resolves.toBe('page')
  expect(reload).not.toHaveBeenCalled()
})

it('a page whose file is gone reloads once, then shows the error', async () => {
  const { tab, reload } = openTab()
  void loadOrReload(gone, tab)
  await vi.advanceTimersByTimeAsync(1)
  expect(reload).toHaveBeenCalledTimes(1)
  await expect(loadOrReload(gone, tab)).rejects.toThrow('Failed to fetch')
  expect(reload).toHaveBeenCalledTimes(1)
})

it('a tab left open through another deployment reloads again', async () => {
  const { tab, reload } = openTab()
  void loadOrReload(gone, tab)
  await vi.advanceTimersByTimeAsync(60_000)
  void loadOrReload(gone, tab)
  await vi.advanceTimersByTimeAsync(1)
  expect(reload).toHaveBeenCalledTimes(2)
})

it('doesn’t reload without a connection', async () => {
  const { tab, reload } = openTab()
  tab.navigator.onLine = false
  await expect(loadOrReload(gone, tab)).rejects.toThrow('Failed to fetch')
  expect(reload).not.toHaveBeenCalled()
})

it('doesn’t reload when it can’t remember that it did', async () => {
  const { tab, reload } = openTab()
  tab.sessionStorage.setItem = () => {
    throw new Error('Storage is blocked')
  }
  await expect(loadOrReload(gone, tab)).rejects.toThrow('Failed to fetch')
  expect(reload).not.toHaveBeenCalled()
})

it('everything loaded lazily uses lazyPage', () => {
  for (const file of readdirSync('src', { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || file.endsWith('lazyPage.ts')) continue
    expect(readFileSync(`src/${file}`, 'utf8'), file).not.toMatch(/\blazy\(/)
  }
})
