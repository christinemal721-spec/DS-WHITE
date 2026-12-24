import test from 'node:test'
import assert from 'node:assert/strict'
import { roundIndex, previewText, previewTime } from '../src/components/messages/roundIndex.ts'

test('a round includes the visible question and reply but never reasoning or templates', () => {
  const { rounds, index } = roundIndex([
    { id: 'u', role: 'user', content: '  你好  ' },
    {
      id: 'a',
      role: 'assistant',
      blocks: [
        { type: 'thinking', text: 'private' },
        { type: 'text', isTemplate: true, text: 'template' },
        { type: 'text', text: '晚安' },
      ],
    },
  ])
  assert.equal(index.get('u'), index.get('a'))
  assert.deepEqual(previewText(rounds[0], false), { user: '你好', ai: '晚安' })
})
test('all 5000 rounds are indexed even outside the rendered page', () => {
  const { rounds, index } = roundIndex(
    Array.from({ length: 5000 }, (_, i) => ({ role: 'user', id: String(i), content: '' }))
  )
  assert.equal(index.get('4999'), 4999)
  assert.deepEqual(previewText(rounds[0], true), { user: 'Attachment', ai: 'No text reply' })
})

test('preview shows the original question date and time in the device time zone', () => {
  const createdAt = new Date(2026, 11, 24, 23, 16).getTime()
  const { rounds } = roundIndex([
    { id: 'u', role: 'user', content: '你好', createdAt },
    { id: 'a', role: 'assistant', createdAt: createdAt + 120000, blocks: [] },
  ])
  assert.equal(previewTime(rounds[0], false), '2026/12/24 23:16')
  assert.equal(previewTime(rounds[0], true), '12/24/2026, 23:16')
})

test('preview omits missing and invalid original dates instead of inventing a timestamp', () => {
  for (const createdAt of [undefined, NaN, Infinity, 9e15]) {
    const { rounds } = roundIndex([{ id: 'u', role: 'user', content: '', createdAt }])
    assert.equal(previewTime(rounds[0], false), undefined)
  }
})
