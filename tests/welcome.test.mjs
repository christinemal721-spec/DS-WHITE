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
      '我在呢。',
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

test('festival greetings replace milestone triggers, retain ordinary greetings and full moon', () => {
  const holidays = [
    [new Date(2026, 1, 16, 12), '今夜，万家灯火。'],
    [new Date(2026, 1, 17, 12), '新岁安康。'],
    [new Date(2026, 2, 3, 12), '灯火可亲，岁岁团圆。'],
    [new Date(2026, 5, 19, 12), '端午安康。'],
    [new Date(2026, 7, 19, 12), '今夜，星河相逢。'],
    [new Date(2026, 8, 25, 12), '愿此夜，人月两圆。'],
    [new Date(2026, 11, 24, 12), '今晚，愿你平安。'],
    [new Date(2026, 11, 25, 12), '圣诞快乐，铃儿响叮当。'],
  ]
  for (const [date, expected] of holidays) {
    assert.equal(line(2, 0, 1, date)[0], expected)
  }
  assert.equal(welcomeLine(now, +now - 10 * 60000, +new Date(2026, 1, 3, 15), 100, 'ocean', '', 0.5)[0], '我在。')
  assert.equal(welcomeLine(now, +now - 60000, +new Date(2025, 4, 13, 15), 1, 'ocean', '', 0.5)[0], '我在呢。')
  // A non-holiday evening within the approximate full-moon window.
  const fullMoon = new Date(2026, 10, 24, 20)
  assert.equal(line(2, 0.5, 1, fullMoon)[0], '今晚，月亮正圆。')
})
