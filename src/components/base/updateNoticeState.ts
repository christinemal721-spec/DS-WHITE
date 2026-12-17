export const NOTICE_VERSION = '1.3.2'

// The old single-value key was overwritten whenever an older bundle ran.
// Keep it read-only for migration; the new high-water mark is never downgraded.
const LEGACY_KEY = 'chat-demo:update-notice'
export const NOTICE_KEY = 'chat-demo:update-notice-latest'

const parts = (version: string | null): number[] =>
  version && /^\d+(?:\.\d+){1,2}$/.test(version) ? version.split('.').map(Number) : []

export const compareNoticeVersions = (left: string | null, right: string): number => {
  const a = parts(left)
  const b = parts(right)
  for (let i = 0; i < 3; i++) {
    const delta = (a[i] ?? 0) - (b[i] ?? 0)
    if (delta !== 0) {
      return delta
    }
  }
  return 0
}

let memorySeen: string | null = null

export const noticeSeen = (version = NOTICE_VERSION): boolean => {
  if (compareNoticeVersions(memorySeen, version) >= 0) {
    return true
  }
  try {
    return [localStorage.getItem(NOTICE_KEY), localStorage.getItem(LEGACY_KEY)].some(
      (seen) => compareNoticeVersions(seen, version) >= 0
    )
  } catch {
    // If local storage is inaccessible, avoid a notice loop.
    return true
  }
}

export const markNoticeSeen = (version = NOTICE_VERSION): void => {
  if (compareNoticeVersions(memorySeen, version) < 0) {
    memorySeen = version
  }
  try {
    const saved = localStorage.getItem(NOTICE_KEY)
    const legacy = localStorage.getItem(LEGACY_KEY)
    const newest = legacy && compareNoticeVersions(legacy, version) > 0 ? legacy : version
    if (compareNoticeVersions(saved, newest) < 0) {
      localStorage.setItem(NOTICE_KEY, newest)
    }
  } catch {
    // The in-memory mark still prevents another modal in this session.
  }
}
