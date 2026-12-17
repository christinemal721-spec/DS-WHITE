import { resolveApiBase, useSettings } from '../../services/settings.js'

export const libraryKey = (kind: 'stars' | 'recent') => {
  const state = useSettings.getState()
  const scope =
    state.apiSource === 'custom'
      ? resolveApiBase(state)
          .split(/[?#]/)[0]
          .replace(/\/\/[^/]*@/, '//')
      : ''
  return 'chat-demo:models:' + state.apiSource + ':' + scope + ':' + kind
}
export const readList = (key: string): string[] => {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}
export const saveList = (key: string, ids: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    // Private browsing may disable storage.
  }
}
export const rememberModel = (id: string) => {
  const key = libraryKey('recent')
  saveList(key, [id, ...readList(key).filter((item) => item !== id)].slice(0, 5))
}
