import { create } from 'zustand'

const marker = 'chat-demo:history-state'
type HistoryState = 'present' | 'missing' | 'empty'

function previous(): HistoryState | null {
  try {
    const state = localStorage.getItem(marker) as HistoryState | null
    // Before this guard shipped, a full export was recorded independently of IndexedDB.
    return state ?? (localStorage.getItem('chat-demo:last-export') ? 'present' : null)
  } catch {
    return null
  }
}

export const useStorageHealth = create(() => ({
  missing: false,
  low: false,
  persistent: null as boolean | null,
  draftFailed: false,
}))

let lastState = previous()

export const recordHistory = (hasData: boolean, intentional = false, priorArchive = false) => {
  const old = previous() ?? lastState ?? (priorArchive ? 'present' : null)
  const missing =
    !intentional &&
    (old === 'missing' ||
      (!old && useStorageHealth.getState().missing) ||
      (!hasData && old === 'present'))
  const state = missing ? 'missing' : hasData ? 'present' : 'empty'
  lastState = state
  try {
    if (localStorage.getItem(marker) !== state) {
      localStorage.setItem(marker, state)
    }
  } catch {
    // Keep the in-memory guard if the browser denies localStorage writes.
  }
  if (useStorageHealth.getState().missing !== missing) {
    useStorageHealth.setState({ missing })
  }
}

export const backupsPaused = () => previous() === 'missing' || useStorageHealth.getState().missing

let checked = 0
export const checkStorage = async (request = false) => {
  if (!navigator.storage || (!request && Date.now() - checked < 60_000)) {
    return
  }
  checked = Date.now()
  const storage = navigator.storage
  try {
    const persistent =
      request && storage.persist ? await storage.persist() : await storage.persisted?.()
    useStorageHealth.setState({ persistent: persistent ?? null })
  } catch {
    useStorageHealth.setState({ persistent: null })
  }
  try {
    const { usage, quota } = await storage.estimate()
    if (usage != null && quota != null && quota > 0) {
      useStorageHealth.setState({ low: quota - usage < Math.min(50 * 1024 ** 2, quota * 0.1) })
    }
  } catch {
    // The estimate is optional. Actual write failures are handled separately.
  }
}
