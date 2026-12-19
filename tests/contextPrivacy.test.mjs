import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

test('legacy presets are not read or copied to the new anchor store', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const entries = new Map([
    ['chat-demo:memory', JSON.stringify({ persona: 'legacy fixture', coreAnchors: ['old anchor'] })],
  ])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => entries.set(key, value),
    },
  })
  try {
    const { useMemory } = await import('../src/services/memory.ts')
    assert.deepEqual(useMemory.getState().coreAnchors, [])
    assert.equal('persona' in useMemory.getState(), false)
    useMemory.getState().setCoreAnchors([' new anchor ', 'new anchor', ''])
    assert.deepEqual(useMemory.getState().coreAnchors, ['new anchor'])
    assert.equal(entries.get('chat-demo:core-anchors:v2'), '["new anchor"]')
    assert.ok(entries.has('chat-demo:memory'), 'leave existing browser storage intact')
    useMemory.getState().reset()
    assert.deepEqual(useMemory.getState().coreAnchors, [])
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
    else delete globalThis.localStorage
  }
})

test('recall preserves the old turn but uses generic speaker labels', async () => {
  // Production resolves TS sources from .js specifiers via Rspack.
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('.') && specifier.endsWith('.js')) {
        const source = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
        if (existsSync(source)) return next(source.href, context)
      }
      return next(specifier, context)
    },
  })
  try {
    const { recallRounds } = await import('../src/services/chat/recall.ts')
    const history = [
      { role: 'user', id: 'u', files: [], content: 'sample question' },
      { role: 'assistant', status: 'done', blocks: [{ type: 'text', text: 'sample answer' }] },
    ]
    const [hit] = recallRounds(history, 'question', new Set())
    assert.equal(hit.text, 'User: sample question\nAssistant: sample answer')
  } finally {
    hook.deregister()
  }
})
