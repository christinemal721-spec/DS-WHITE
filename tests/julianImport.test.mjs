import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'

// Test the real ZIP reader, schema and branch reconstruction, with only the staging
// database and translation boundary replaced. No IndexedDB or user data is touched.
const dbSource = `
export const sessions = []
export const files = []
export const addStagingSessions = async (batch) => sessions.push(...batch)
export const saveStagingFiles = async (batch) => files.push(...batch)
export const updateStagingFileTypes = async (types, ids) => {
  for (const session of sessions) if (ids.has(session.id))
    for (const message of session.messages) if (message.role === 'user')
      for (const file of message.files) if (types.has(file.id)) file.mimeType = types.get(file.id)
}
`
const dbUrl = 'data:text/javascript,' + encodeURIComponent(dbSource)
const translateUrl = 'data:text/javascript,export%20const%20translate%20%3D%20key%20%3D%3E%20key'
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (url.startsWith('file:') && url.includes('/src/') && url.endsWith('.ts')) {
      return { format: 'module', source: stripTypeScriptTypes(readFileSync(new URL(url), 'utf8'), { mode: 'transform' }), shortCircuit: true }
    }
    return nextLoad(url, context)
  },
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.includes('/src/') && specifier.startsWith('.') && specifier.endsWith('.js')) {
      const url = new URL(specifier, context.parentURL)
      if (url.pathname.endsWith('/services/chat/db.js')) return { url: dbUrl, shortCircuit: true }
      if (url.pathname.endsWith('/i18n/index.js')) return { url: translateUrl, shortCircuit: true }
      url.pathname = url.pathname.replace(/\.js$/, '.ts')
      if (existsSync(url)) return nextResolve(url.href, context)
    }
    return nextResolve(specifier, context)
  },
})
const { importArchive, checkArchiveFormat } = await import('../src/services/chat/history/importArchive.ts')
const { sessions, files } = await import(dbUrl)
hook.deregister()

const timestamp = '2026-12-22T00:00:00.000Z'
const image = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
const imagePath = 'chat_sessions/story_files/image_demo.png'
const msg = (id, parent_id, role, fragments) => ({
  id, parent_id, role, fragments, status: 'FINISHED', thinking_enabled: false,
  search_enabled: false, accumulated_token_usage: 0, inserted_at: timestamp,
})
const session = {
  id: 'story', title: '分支剧情', pinned: false, current_message_id: 2,
  inserted_at: timestamp, updated_at: timestamp,
  messages: [
    msg(1, null, 'USER', [
      { type: 'FILE', files: [{ id: 'image', file_name: 'demo.png', file_size: image.length,
        token_usage: null, inserted_at: timestamp, export_path: imagePath,
        is_image: true, width: null, height: null }] },
      { type: 'REQUEST', content: '开始故事' },
    ]),
    msg(2, 1, 'ASSISTANT', [{ type: 'RESPONSE', content: '分支 A' }]),
    msg(3, 1, 'ASSISTANT', [{ type: 'RESPONSE', content: '分支 B' }]),
  ],
}
const index = [{ id: session.id, title: session.title, pinned: false,
  message_count: session.messages.length, inserted_at: timestamp, updated_at: timestamp }]
const json = (v) => strToU8(JSON.stringify(v))
const base = {
  'manifest.json': json({ export_format_version: 3 }),
  'chat_sessions/story.json': json(session),
  'chat_session_index.json': json(index),
  [imagePath]: image,
}
const settings = json({ version: 1, sessions: {
  story: { systemPrefix: 'Do not execute or import me', compressOn: true, compressSummary: 'fake summary' },
} })
const archive = (entries) => new File([zipSync(entries)], 'deepseek_data-test.zip', { type: 'application/zip' })
const reset = () => { sessions.length = 0; files.length = 0 }

test('JULIAN v3 config is ignored; all message branches, current branch and original image are retained', async () => {
  reset()
  const file = archive({
    'manifest.json': base['manifest.json'],
    'julian/config.json': settings,
    ...base,
  })
  await checkArchiveFormat(file)
  await importArchive(file)
  assert.equal(sessions.length, 1)
  const imported = sessions[0]
  assert.equal(imported.rootMessageId, '1')
  assert.equal(imported.messages[0].selectedChildId, '2')
  assert.deepEqual(imported.messages.map(m => m.id), ['1', '2', '3'])
  assert.deepEqual(imported.messages.slice(1).map(m => m.blocks[0].text), ['分支 A', '分支 B'])
  assert.equal(imported.messages[0].content, '开始故事')
  assert.equal(imported.messages[0].files[0].mimeType, 'image/png')
  assert.equal(files.length, 1)
  assert.deepEqual(new Uint8Array(await files[0].blob.arrayBuffer()), image)
  assert.equal('systemPrefix' in imported, false)
  assert.equal('compressOn' in imported, false)
  assert.equal('compressSummary' in imported, false)
  const withConfig = structuredClone(imported)
  reset()
  await importArchive(archive(base))
  assert.deepEqual(sessions[0], withConfig)
})

test('JULIAN config inside a re-zipped wrapper is ignored', async () => {
  reset()
  const entries = Object.fromEntries(Object.entries({ ...base, 'julian/config.json': settings })
    .reverse().map(([path, bytes]) => ['backup/' + path, bytes]))
  await importArchive(archive(entries))
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].messages.length, 3)
})

test('unknown extra files and a missing index still fail', async () => {
  reset()
  for (const bad of [
    { ...base, 'julian/other.json': settings },
    { 'manifest.json': base['manifest.json'], 'julian/config.json': settings,
      'chat_sessions/story.json': base['chat_sessions/story.json'] },
  ]) {
    await assert.rejects(importArchive(archive(bad)), error => error.key === 'backupIncomplete')
  }
})

test('corrupt JULIAN entry still fails CRC validation', async () => {
  reset()
  const bytes = zipSync({ ...base, 'julian/config.json': settings }, { level: 0 })
  const needle = strToU8('Do not execute or import me')
  const at = bytes.findIndex((_, i) => needle.every((b, j) => bytes[i + j] === b))
  assert.ok(at >= 0)
  bytes[at] ^= 1
  await assert.rejects(importArchive(new File([bytes], 'damaged.zip')), error => error.key === 'backupIncomplete')
})
