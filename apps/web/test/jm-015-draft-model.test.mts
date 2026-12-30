import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  fetchNarrationEditScript,
  fetchNarrationRoundRecord,
  fetchNarrationRounds,
} from '../lib/narration-round-client.ts'
import { buildNarrationPayload, emptyNarrationForm } from '../lib/narration-form.ts'
import { draftSnapshotToRaw, parseDraftEnvelope, parseDraftSnapshot } from '../lib/narration-draft-parse.ts'
import { editorBaselineOf, snapshotFromState } from '../lib/narration-draft-model.ts'
import { buildMergedUpdatePayload } from '../lib/narration-save-merge.ts'
import { createNarrationApi } from '../lib/narration-api.ts'
import {
  parseEditScriptEnvelope,
  parseRestartEnvelope,
  parseRoundRecordEnvelope,
  parseRoundsEnvelope,
} from '../lib/narration-round-parse.ts'
import type { JmTask, JmTaskPrompts } from '../lib/narration-types.ts'
import { LatestRequestGate } from '../app/workbench/[workbench]/projects/[projectId]/narration/latest-request.ts'

function taskFixture(overrides: Partial<JmTask> = {}): JmTask {
  return {
    id: 'jmt_round_fixture',
    projectId: 'prj_fixture',
    name: '合成任务',
    kind: 'narration',
    script: '第一段文案',
    scene: '合成场景',
    speed: 1,
    budget: 300,
    spent: 0,
    segments: [],
    duration_source: 'auto',
    expected_seconds: null,
    timing: null,
    pace_profile: null,
    pace_analysis: null,
    shooting_mode: 'tripod',
    wardrobe: '',
    tail_frame: null,
    libraryId: null,
    libraryName: null,
    materialRevision: null,
    modelProfileKey: null,
    modelConfigVersion: null,
    modelParameters: {},
    tour_settings: null,
    tour: { enabled: false, locked: false, segment_count: 0, frozen_segments: [], pending_segments: [] },
    media: { person: null, voice: null },
    version: 1,
    round_number: 1,
    round_key: 'r1',
    createdAt: '2026-12-25T00:00:00.000Z',
    updatedAt: '2026-12-25T00:00:00.000Z',
    ...overrides,
  }
}

function promptSegmentFixture(
  index: number,
  text: string,
  duration: number,
  useFirstTailFrame = false,
): JmTaskPrompts['segments'][number] {
  return {
    index,
    text,
    duration,
    speech_rate: null,
    manual: false,
    status: 'draft',
    prompt: `自动${index === 1 ? '一' : '二'}`,
    prompt_override: null,
    auto_prompt: `自动${index === 1 ? '一' : '二'}`,
    is_custom: false,
    utf16_length: 3,
    code_point_length: 3,
    remaining_utf16: 100,
    uses_first_segment_tail_frame: useFirstTailFrame,
    editable: true,
  }
}

function promptsFixture(task: JmTask): JmTaskPrompts {
  return {
    task,
    segments: [promptSegmentFixture(1, '第一段文案', 6), promptSegmentFixture(2, '第二段文案', 5, true)],
    shooting_mode: 'tripod',
    wardrobe: '',
    effective_wardrobe: '',
    limits: {} as JmTaskPrompts['limits'],
    tail_frame: null as unknown as JmTaskPrompts['tail_frame'],
    prompt_history: [],
  }
}

function mergePayload(task: JmTask, prompts: JmTaskPrompts, overrides: Record<string, unknown>) {
  const form = {
    ...emptyNarrationForm(),
    name: task.name,
    script: task.script,
    speed: '1',
    budgetCny: '0.0003',
  }
  return buildMergedUpdatePayload({
    form,
    model: undefined,
    snapshot: undefined,
    currentTask: task,
    segmentDrafts: [
      { text: '第一段文案', duration: '6' },
      { text: '第二段文案', duration: '5' },
    ],
    prompts,
    shootingMode: 'tripod',
    wardrobe: '',
    promptDrafts: { 1: '自动一', 2: '自动二' },
    ...overrides,
  } as Parameters<typeof buildMergedUpdatePayload>[0])
}

test('JM-015 草稿快照序列化保留表单、分段与提示词草稿并可严格解析', () => {
  const form = { ...emptyNarrationForm(), name: '草稿名', script: '草稿文案', speed: '2' }
  const snapshot = snapshotFromState({
    form,
    segments: [{ text: '第一段', duration: '6' }],
    prompts: { shootingMode: 'selfie', wardrobe: '白色外套', promptDrafts: { 2: '自定义提示词' } },
  })
  const raw = draftSnapshotToRaw(snapshot)
  const parsed = parseDraftSnapshot(raw)
  assert.ok(parsed)
  assert.equal(parsed.form.name, '草稿名')
  assert.equal(parsed.form.speed, '2')
  assert.deepEqual(parsed.segments, [{ text: '第一段', duration: '6' }])
  assert.deepEqual(parsed.prompts, {
    shootingMode: 'selfie',
    wardrobe: '白色外套',
    promptDrafts: { 2: '自定义提示词' },
  })
  assert.equal(parseDraftSnapshot({ ...raw, schema: 2 }), undefined)
  assert.equal(parseDraftSnapshot({ ...raw, segments: [{ text: '第一段' }] }), undefined)
})

test('JM-015 旧草稿保留文案，缺少人民币金额时不推断币种或自动填入默认金额', () => {
  const base = { ...emptyNarrationForm(), name: '历史草稿', script: '保留这行文案。' }
  const snapshot = { schema: 1, segments: [], prompts: null }
  const legacy = { ...base, budget: '731', budgetCny: undefined }
  const restored = parseDraftSnapshot({ ...snapshot, form: legacy })
  assert.ok(restored)
  assert.equal(restored.form.script, base.script)
  assert.equal(restored.form.budgetCny, '')
  assert.equal(buildNarrationPayload(restored.form, undefined).ok, false)
  assert.equal(Object.hasOwn(restored.form, 'budget'), false)
  const current = parseDraftSnapshot({ ...snapshot, form: { ...legacy, budgetCny: '0.000731' } })
  assert.ok(current)
  const saved = buildNarrationPayload(current.form, undefined)
  assert.ok(saved.ok)
  assert.deepEqual(saved.value.budget_cny, { currency: 'CNY', amount: '0.000731' })
  assert.equal(Object.hasOwn(saved.value, 'budget'), false)
  assert.equal(parseDraftSnapshot({ ...snapshot, form: { ...legacy, budget: 731 } }), undefined)
  assert.equal(parseDraftSnapshot({ ...snapshot, form: { ...legacy, budgetCny: 731 } }), undefined)
})

test('JM-015 草稿信封支持空草稿与版本 1 校验', () => {
  assert.equal(parseDraftEnvelope({ status: 'ok', draft: null }), null)
  const draft = {
    id: 'jmd_1',
    task: 'jmt_1',
    round_key: 'r1',
    version: 1,
    baseline: 'base',
    snapshot: draftSnapshotToRaw(
      snapshotFromState({ form: emptyNarrationForm(), segments: [], prompts: null }),
    ),
    pending: true,
    edited_at: 100,
    checkpoint: 'cp',
    saved_at: '2026-12-25T00:00:00.000Z',
  }
  assert.equal(parseDraftEnvelope({ status: 'ok', draft })?.checkpoint, 'cp')
  assert.equal(parseDraftEnvelope({ status: 'ok', draft: { ...draft, version: 2 } }), undefined)
  assert.equal(parseDraftEnvelope({ status: 'ok' }), undefined)
})

test('JM-015 基线随版本、轮次和任务内容变化且保持键顺序稳定', () => {
  const task = taskFixture({ segments: [{ text: '第一段文案', duration: 6 }] })
  const baseline = editorBaselineOf(task)
  assert.equal(
    editorBaselineOf({ ...task, modelParameters: { b: 1, a: 2 } }),
    editorBaselineOf({
      ...task,
      modelParameters: { a: 2, b: 1 },
    }),
  )
  assert.notEqual(baseline, editorBaselineOf({ ...task, version: 2 }))
  assert.notEqual(baseline, editorBaselineOf({ ...task, round_key: 'rk-next', round_number: 2 }))
  assert.notEqual(baseline, editorBaselineOf({ ...task, name: '另一名称' }))
  assert.notEqual(baseline, editorBaselineOf({ ...task, segments: [{ text: '第一段文案', duration: 8 }] }))
})

test('JM-015 显式保存合并计划分段、提示词修改与拍摄风格，未改字段不发送', () => {
  const task = taskFixture({
    segments: [
      { index: 1, text: '第一段文案', duration: 6 },
      { index: 2, text: '第二段文案', duration: 5 },
    ],
    shooting_mode: 'tripod',
  })
  const prompts = promptsFixture(task)
  const unchanged = mergePayload(task, prompts, {})
  assert.ok(unchanged.ok)
  assert.equal('segments' in unchanged.value, false)
  assert.equal('prompt_edits' in unchanged.value, false)
  assert.equal('shooting_mode' in unchanged.value, false)
  assert.equal(unchanged.value.expectedVersion, 1)

  const changed = mergePayload(task, prompts, {
    segmentDrafts: [
      { text: '第一段新文案', duration: '8' },
      { text: '第二段文案', duration: '5' },
    ],
    shootingMode: 'selfie',
    wardrobe: '白色外套',
    promptDrafts: { 1: '自动一', 2: '手改提示词' },
  })
  assert.ok(changed.ok)
  assert.deepEqual(changed.value.segments, [
    { text: '第一段新文案', duration: 8 },
    { text: '第二段文案', duration: 5 },
  ])
  assert.deepEqual(changed.value.prompt_edits, [{ index: 2, text: '手改提示词' }])
  assert.equal(changed.value.shooting_mode, 'selfie')
  assert.equal(changed.value.wardrobe, '白色外套')
})

test('JM-015 轮次历史与生成记录响应解析接受长轮次键并拒绝缺字段', () => {
  const longKey = `web-jmt_round_fixture-r2-${'a'.repeat(60)}`
  assert.ok(longKey.length > 64)
  const round = {
    round_number: 1,
    round_key: 'r1',
    name: '合成任务',
    status: 'draft',
    archived_at: '2026-12-25T00:00:00.000Z',
    budget: 300,
    spent: 50,
    authorized: true,
    output: null,
    segments: [{ index: 1, text: '文案', duration: 6, status: 'draft', cost: 0, file: null }],
    downloads: [{ kind: 'record', label: '下载文案与生成记录' }],
  }
  const rounds = parseRoundsEnvelope({
    status: 'ok',
    task_id: 'jmt_round_fixture',
    round_number: 2,
    round_key: longKey,
    rounds: [round],
  })
  assert.equal(rounds?.rounds[0]?.authorized, true)
  assert.equal(
    parseRoundsEnvelope({
      status: 'ok',
      task_id: 'x',
      round_number: 2,
      round_key: 'k',
      rounds: [{ round_number: 1 }],
    }),
    undefined,
  )
  assert.ok(
    parseRoundRecordEnvelope({
      status: 'ok',
      schema_version: 'jm.generation-record.v1',
      file_name: '第1轮-文案与生成记录.json',
      record: { task_id: 'jmt_round_fixture' },
    }),
  )
  assert.equal(parseRoundRecordEnvelope({ status: 'ok', record: {} }), undefined)
})

test('JM-015 剪辑稿与重新制作响应解析接受长轮次键并拒绝缺字段', () => {
  const longKey = `web-jmt_round_fixture-r2-${'a'.repeat(60)}`
  const exported = parseEditScriptEnvelope({
    status: 'ok',
    schema_version: 'jm.edit-script.export.v1',
    file_name: '合成任务-剪辑稿-v2.json',
    export: {
      schema_version: 'jm.edit-script.export.v1',
      task_id: 'jmt_round_fixture',
      task_version: 2,
      round: { number: 2, key: longKey },
      planned_segments: [],
      history: [],
    },
  })
  assert.equal(exported?.export.task_version, 2)
  assert.equal(
    parseEditScriptEnvelope({
      status: 'ok',
      schema_version: 'jm.edit-script.export.v1',
      file_name: 'x.json',
      export: { schema_version: 'jm.edit-script.export.v1', task_id: 'x' },
    }),
    undefined,
  )
  assert.equal(
    parseRestartEnvelope({
      status: 'ok',
      unchanged: false,
      task: { id: 'jmt_round_fixture' },
      rounds: [],
    }),
    undefined,
  )
})

test('JM-015 导出只接收当前任务的独立剪辑稿', async (t) => {
  const schema = 'jm.edit-script.export.v1'
  const script = {
    schema_version: schema,
    task_id: 'task-a',
    task_version: 3,
    round: { number: 2, key: 'r2' },
    planned_segments: [],
    history: [],
  }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ status: 'ok', file_name: '稿件.json', schema_version: schema, export: script }),
  )
  const download = (task: string) => fetchNarrationEditScript('space', 'project', task)
  assert.deepEqual((await download('task-a')).export, script)
  await assert.rejects(download('task-b'), { code: 'NARRATION_RESPONSE_INVALID' })
  const api = createNarrationApi('space', 'project')
  const task = taskFixture({ id: 'task-a', version: 3 })
  assert.deepEqual((await api.editScript(task)).export, script)
  await assert.rejects(api.editScript({ ...task, version: 2 }), /任务已更新/u)
})

test('JM-001 共享保存使用已加载的模型，无效预算不发送请求', async (context) => {
  const requests = context.mock.method(globalThis, 'fetch', async () => Response.error())
  const api = createNarrationApi('space', 'project')
  const form = { ...emptyNarrationForm(), name: '合成任务', budgetCny: '1.0000001' }
  await assert.rejects(api.save(null, form, []), /人民币预算/u)
  assert.equal(requests.mock.callCount(), 0)
})

test('JM-015 历史记录下载必须与请求的任务和轮次一致', async (t) => {
  const schema = 'jm.generation-record.v1'
  const record = { schema_version: schema, task_id: 'task-a', round_key: 'r1' }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ status: 'ok', file_name: '历史.json', schema_version: schema, record }),
  )
  const download = (task: string, round: string) => fetchNarrationRoundRecord('space', 'project', task, round)
  assert.deepEqual((await download('task-a', 'r1')).record, record)
  await assert.rejects(download('task-b', 'r1'), { code: 'NARRATION_RESPONSE_INVALID' })
  await assert.rejects(download('task-a', 'r2'), { code: 'NARRATION_RESPONSE_INVALID' })
})

test('JM-015 历史列表不得显示其他任务的轮次', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ status: 'ok', task_id: 'task-a', round_key: 'r1', round_number: 1, rounds: [] }),
  )
  const history = (task: string) => fetchNarrationRounds('space', 'project', task)
  assert.equal((await history('task-a')).taskId, 'task-a')
  await assert.rejects(history('task-b'), { code: 'NARRATION_RESPONSE_INVALID' })
})

test('JM-015 最新请求凭证只允许最后一次读取写入，失效后旧回执永久作废', () => {
  const gate = new LatestRequestGate()
  const first = gate.begin()
  const second = gate.begin()
  assert.equal(gate.isCurrent(first), false, '后一次读取必须取代前一次读取')
  assert.equal(gate.isCurrent(second), true)
  gate.invalidate()
  assert.equal(gate.isCurrent(second), false, '任务切换或卸载后旧回执不得再写入')
  const third = gate.begin()
  assert.equal(gate.isCurrent(second), false)
  assert.equal(gate.isCurrent(third), true)
})
