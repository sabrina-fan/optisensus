import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildNarrationPayload, emptyNarrationForm, formFromTask } from '../lib/narration-form.ts'
import { parseTaskValue } from '../lib/narration-parse.ts'
import { buildMergedUpdatePayload } from '../lib/narration-save-merge.ts'

test('新建口播任务拒绝无效微元，保留合法预算和小数语速', () => {
  const form = { ...emptyNarrationForm(), name: '口播', speed: '4.2' }
  const submit = (budget: string) => buildNarrationPayload({ ...form, budget }, undefined)
  for (const amount of [1, Number.MAX_SAFE_INTEGER]) {
    const result = submit(String(amount))
    assert.ok(result.ok)
    assert.equal(result.value.budget, amount)
    assert.equal(result.value.speed, 4.2)
  }
  for (const budget of [
    '0',
    '-1',
    '0.5',
    '1.5',
    '1.0000000000000001',
    '9007199254740992',
    'Infinity',
    'NaN',
    ' ',
  ]) {
    assert.equal(submit(budget).ok, false, budget)
  }
})

test('旧任务原额可读，预算修正前不生成编辑请求', () => {
  const currentTask = parseTaskValue({
    id: 'task',
    projectId: 'garden',
    kind: 'narration',
    name: '原任务',
    script: '早上好。',
    scene: '公园',
    speed: 4.2,
    budget: 0,
    spent: 0,
    libraryId: null,
    libraryName: null,
    materialRevision: null,
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    version: 3,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    segments: [],
    media: { person: null, voice: null },
  })
  assert.ok(currentTask)
  const original = formFromTask(currentTask, [])
  assert.equal(original.budget, '0')
  const edit = (budget: string) =>
    buildMergedUpdatePayload({
      currentTask,
      form: { ...original, budget, script: '下午好。' },
      model: undefined,
      snapshot: undefined,
      segmentDrafts: [],
      prompts: null,
      shootingMode: 'tripod',
      wardrobe: '',
      promptDrafts: {},
    })
  for (const budget of [original.budget, '1.5', '1.0000000000000001', '9007199254740992'])
    assert.equal(edit(budget).ok, false, budget)
  const corrected = edit('1')
  assert.ok(corrected.ok)
  assert.equal(corrected.value.budget, 1)
  assert.equal(corrected.value.expectedVersion, 3)
  assert.equal(corrected.value.script, '下午好。')
  assert.equal(currentTask.budget, 0)
})
