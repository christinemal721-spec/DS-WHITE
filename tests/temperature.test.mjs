import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeTemperature, temperatureFields } from '../src/services/chat/temperature.ts'

test('settings accept the slider endpoints and normalize to one decimal', () => {
  assert.equal(normalizeTemperature(0), 0)
  assert.equal(normalizeTemperature(2), 2)
  assert.equal(normalizeTemperature(0.7000000000000001), 0.7)
  for (const invalid of [undefined, null, '1', true, NaN, Infinity, -0.01, 2.01]) {
    assert.equal(normalizeTemperature(invalid), undefined)
  }
})

test('actual parameter fields are omitted while thinking and when using model default', () => {
  assert.deepEqual(temperatureFields(0, false), { temperature: 0 })
  assert.deepEqual(temperatureFields(1.6, false), { temperature: 1.6 })
  assert.deepEqual(temperatureFields(1.6, true), {})
  assert.deepEqual(temperatureFields(undefined, false), {})
  assert.deepEqual(temperatureFields(Infinity, false), {})
})
