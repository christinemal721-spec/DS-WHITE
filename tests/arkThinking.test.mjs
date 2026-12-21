import assert from 'node:assert/strict'
import test from 'node:test'
import { arkAlwaysThinks, arkThinkingFields } from '../src/services/api/arkThinking.ts'

test('Ark sends both thinking settings for controllable model IDs and endpoint IDs', () => {
  for (const model of ['deepseek-v4-1-flash-261214', 'doubao-seed-2-2-turbo-261215', 'ep-example']) {
    for (const type of ['enabled', 'disabled']) {
      assert.deepEqual(arkThinkingFields(model, { type }), { thinking: { type } })
    }
  }
})

test('documented always-thinking Ark models never receive a thinking override', () => {
  for (const model of [' GLM-5-4-261123 ', 'glm-5-3-flash-260828', 'kimi-k3-1-pro-261024']) {
    assert.equal(arkAlwaysThinks(model), true)
    assert.deepEqual(arkThinkingFields(model, { type: 'disabled' }), {})
    assert.deepEqual(arkThinkingFields(model, { type: 'enabled' }), {})
  }
  assert.equal(arkAlwaysThinks('glm-5-2-260617'), false)
})
