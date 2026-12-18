import assert from 'node:assert/strict'
import test from 'node:test'
import { groupModels, modelDisplayName } from '../src/services/modelGroups.ts'

const siliconId = 'deepseek-ai/DeepSeek-V4.1-Flash'
const proId = 'Pro/' + siliconId

test('SiliconFlow shows 1214 while retaining the API model IDs and Pro badge', () => {
  assert.equal(modelDisplayName(siliconId, true), 'DeepSeek-V4.1-Flash-1214')
  assert.equal(modelDisplayName(proId, true), 'DeepSeek-V4.1-Flash-1214 · Pro')
  assert.deepEqual(groupModels([siliconId, proId], true)[0].models, [
    { id: siliconId, name: 'DeepSeek-V4.1-Flash-1214', pro: false },
    { id: proId, name: 'DeepSeek-V4.1-Flash-1214', pro: true },
  ])
})

test('the 1214 alias is not applied outside SiliconFlow', () => {
  assert.equal(modelDisplayName('deepseek-flash'), 'deepseek-flash')
  assert.equal(modelDisplayName(siliconId), 'DeepSeek-V4.1-Flash')
})
