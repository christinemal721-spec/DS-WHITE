import assert from 'node:assert/strict'
import test from 'node:test'
import { indexedInvalidFileIds } from '../src/services/api/indexedFileError.ts'

const imageMessage = (id) => ({
  role: 'user',
  content: [{ type: 'image', source: { type: 'file', file_id: id } }],
})
const errorAt = (index) =>
  'Failed to deserialize the JSON body into the target type: messages[' +
  index + '].content: invalid file_id at line 1 column 312'

test('an old attachment at index 0 is repaired without touching later attachments', () => {
  const sent = [imageMessage('old'), imageMessage('healthy'), { role: 'user', content: '你好呀' }]
  assert.deepEqual(indexedInvalidFileIds(422, errorAt(0), sent), new Set(['old']))
})

test('uses the actual request index, even in long conversations', () => {
  const sent = Array.from({ length: 2768 }, () => imageMessage('healthy'))
  sent[2766] = imageMessage('old')
  assert.deepEqual(indexedInvalidFileIds(400, errorAt(2766), sent), new Set(['old']))
})

test('no unscoped upload on unmatched position, plain text or unrelated error', () => {
  const sent = [{ role: 'user', content: 'hello' }, imageMessage('healthy')]
  assert.deepEqual(indexedInvalidFileIds(422, errorAt(10), sent), new Set())
  assert.deepEqual(indexedInvalidFileIds(400, errorAt(0), sent), new Set())
  assert.equal(indexedInvalidFileIds(400, 'invalid JSON', sent), null)
  assert.equal(indexedInvalidFileIds(429, errorAt(1), sent), null)
})
