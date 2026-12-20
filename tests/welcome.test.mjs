import assert from 'node:assert/strict'
import test from 'node:test'
import { elapsed, welcomeLine } from '../src/components/session/welcomeLines.ts'
const now = new Date(2026, 4, 13, 15)
const line = (minutes, roll = 0.5, count = 1, time = now) =>
  welcomeLine(time, +time - minutes * 60000, +time - minutes * 60000, count, 'ocean', '', roll)
test('empty history and calendar priority', () => {
  assert.equal(line(0, 0.5, 0)[1], 'Hello, world.')
  assert.equal(line(2, 0.5, 1, new Date(2028, 1, 29, 12))[0], '四年一遇的今天。')
  assert.equal(line(2, 0.5, 1, new Date(2026, 0, 1, 12))[1], 'The first words of a new year.')
})
test('elapsed labels omit zero units', () => {
  assert.equal(elapsed(137 * 60000, false), '距上次对话 2 小时 17 分钟')
  assert.equal(elapsed(86400000, true), '1d ago')
  assert.equal(elapsed(100, false), '刚刚')
})
test('intervals and palette', () => {
  assert.deepEqual(
    [1, 5, 60, 360, 1440, 5760, 10080, 43200].map((m) => line(m)[0]),
    [
      '还有什么想说的？',
      '我在。',
      '你回来了。',
      '今天过得怎么样？',
      '好久不见。',
      '好久不见。',
      '别来无恙。',
      '好久不见，近来可好？',
    ]
  )
  assert.equal(line(100, 0.75)[0], '潮汐如约而至。')
})
