import test from 'node:test'
import assert from 'node:assert/strict'

const store = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  },
})
let instance = 0
const restart = () => import('../src/services/storageHealth.ts?run=' + ++instance)

test('initial empty history and intentional deletion do not trip the guard', async () => {
  store.clear()
  const state = await restart()
  state.recordHistory(false)
  assert.equal(state.backupsPaused(), false)
  state.recordHistory(true)
  state.recordHistory(false, true)
  state.recordHistory(false)
  assert.equal(state.backupsPaused(), false)
})

test('unexpected loss survives a new chat and reload until a successful restore', async () => {
  store.clear()
  const first = await restart()
  first.recordHistory(true)
  const next = await restart()
  next.recordHistory(false)
  assert.equal(next.backupsPaused(), true)
  next.recordHistory(true)
  const reopened = await restart()
  reopened.recordHistory(true)
  assert.equal(reopened.backupsPaused(), true)
  reopened.recordHistory(true, true)
  assert.equal(reopened.backupsPaused(), false)
})

test('blocked storage retains the in-memory guard', async () => {
  store.clear()
  const state = await restart()
  const original = localStorage.setItem
  localStorage.setItem = () => {
    throw new Error('Denied')
  }
  try {
    state.recordHistory(true)
    state.recordHistory(false)
    assert.equal(state.backupsPaused(), true)
  } finally {
    localStorage.setItem = original
  }
})

test('permission and low-space checks use actual browser results', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: { persist: async () => false, estimate: async () => ({ quota: 1000, usage: 990 }) },
    },
  })
  const state = await restart()
  await state.checkStorage(true)
  assert.equal(state.useStorageHealth.getState().persistent, false)
  assert.equal(state.useStorageHealth.getState().low, true)
})

test('upgrade recognizes existing exports and archives without a new marker', async () => {
  store.clear()
  store.set('chat-demo:last-export', '100')
  const exported = await restart()
  exported.recordHistory(false)
  assert.equal(exported.backupsPaused(), true)
  store.clear()
  const archive = await restart()
  archive.recordHistory(false, false, true)
  assert.equal(archive.backupsPaused(), true)
  archive.recordHistory(false, true)
  archive.recordHistory(false, false, true)
  assert.equal(archive.backupsPaused(), false)
})
