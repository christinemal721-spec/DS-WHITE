import { create } from 'zustand'

type MemoryState = {
  coreAnchors: string[]
  setCoreAnchors: (anchors: string[]) => void
  reset: () => void
}

// The previous store could contain bundled defaults. Only read anchors saved
// explicitly under the new key; leave existing chats and storage untouched.
const KEY = 'chat-demo:core-anchors:v2'

const normalize = (anchors: unknown[]) => [
  ...new Set(
    anchors
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
  ),
]

const load = (): string[] => {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(stored) ? normalize(stored) : []
  } catch {
    return []
  }
}

export const useMemory = create<MemoryState>((set) => {
  const setCoreAnchors = (anchors: string[]) => {
    const coreAnchors = normalize(anchors)
    set({ coreAnchors })
    try {
      localStorage.setItem(KEY, JSON.stringify(coreAnchors))
    } catch {
      // Keep the setting in memory if storage is unavailable.
    }
  }
  return { coreAnchors: load(), setCoreAnchors, reset: () => setCoreAnchors([]) }
})
