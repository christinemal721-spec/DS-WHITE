import test from 'node:test'
import assert from 'node:assert/strict'

const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  },
})
const moduleUrl = new URL('../src/components/base/updateNoticeState.ts', import.meta.url)
let serial = 0
const freshRuntime = () => import(moduleUrl.href + '?runtime=' + ++serial)
const legacy = 'chat-demo:update-notice'

test('acknowledging 1.3.2 survives a stale 1.1.2 writer and a fresh runtime', async () => {
  storage.clear()
  storage.set(legacy, '1.1.2')
  const state = await freshRuntime()
  assert.equal(state.noticeSeen(), false)
  state.markNoticeSeen()
  assert.equal(storage.get(state.NOTICE_KEY), '1.3.2')
  storage.set(legacy, '1.1.2')
  const reloaded = await freshRuntime()
  assert.equal(reloaded.noticeSeen(), true)
  assert.equal(reloaded.noticeSeen('1.1.2'), true)
  assert.equal(reloaded.noticeSeen('1.3'), true)
  assert.equal(reloaded.noticeSeen('1.3.3'), false)
  reloaded.markNoticeSeen('1.1.2')
  assert.equal(storage.get(state.NOTICE_KEY), '1.3.2')
})

test('an already acknowledged later legacy version migrates without downgrading', async () => {
  storage.clear()
  storage.set(legacy, '1.10.0')
  const state = await freshRuntime()
  assert.equal(state.noticeSeen(), true)
  state.markNoticeSeen()
  assert.equal(storage.get(state.NOTICE_KEY), '1.10.0')
  storage.set(legacy, '1.1.2')
  const reloaded = await freshRuntime()
  assert.equal(reloaded.noticeSeen('1.9.0'), true)
  assert.equal(reloaded.noticeSeen('1.10.1'), false)
})

test('invalid legacy marker cannot accidentally suppress the new notice', async () => {
  storage.clear()
  storage.set(legacy, 'not-a-version')
  const state = await freshRuntime()
  assert.equal(state.noticeSeen(), false)
})
