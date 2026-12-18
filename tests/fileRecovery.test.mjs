import test from 'node:test'
import assert from 'node:assert/strict'
import {
  invalidFilePattern,
  remoteSnapshot,
  rejectedFiles,
} from '../src/services/chat/fileRecovery.ts'
import { toRequestMessages } from '../src/services/chat/reply.ts'
const file = (id, type = 'image') => ({ type, source: { type: 'file', file_id: id } })
const sent = [
  { role: 'user', content: [file('file-api-old'), file('file-api-doc', 'document')] },
  { role: 'user', content: [file('file-api-new')] },
]
test('content error only invalidates files sent in the indicated message', () => {
  const reason =
    'Failed to deserialize the JSON body into the target type: messages[0].content: invalid file_id at line 1 column 312 (request_id: abc)'
  assert.ok(invalidFilePattern.test(reason))
  assert.deepEqual([...rejectedFiles(sent, reason)], ['file-api-old', 'file-api-doc'])
  assert.deepEqual([...rejectedFiles([{ role: 'user', content: '你好呀' }], reason)], [])
  assert.equal(invalidFilePattern.test('messages[0].content: invalid image'), false)
})
test('block-specific and named errors only target the rejected file', () => {
  for (const path of ['messages.0.content.1', 'messages[0].content[1]']) {
    const err = path + '.source.file_id: invalid file_id'
    assert.ok(invalidFilePattern.test(err))
    assert.deepEqual([...rejectedFiles(sent, err)], ['file-api-doc'])
  }
  assert.deepEqual(
    [...rejectedFiles(sent, 'file data not found for file_id file-api-new')],
    ['file-api-new']
  )
})
test('missing local originals never enter the remote request or change saved data', () => {
  const user = {
    role: 'user',
    content: '你好呀',
    files: [{ serverId: 'local:123', isImage: true }],
  }
  assert.equal(toRequestMessages([], remoteSnapshot(user))[0].content, '你好呀')
  assert.equal(toRequestMessages([], user)[0].content[0].source.file_id, 'local:123')
  const uploaded = { ...user, files: [{ serverId: 'file-api-real', isImage: true }] }
  assert.equal(
    toRequestMessages([], remoteSnapshot(uploaded))[0].content[0].source.file_id,
    'file-api-real'
  )
})
test('content index may omit latest_reminder', () => {
  const request = [{ role: 'latest_reminder', content: 'test' }, ...sent]
  assert.deepEqual(
    [...rejectedFiles(request, 'messages[0].content: invalid file_id')],
    ['file-api-old', 'file-api-doc']
  )
})
