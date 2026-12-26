import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { promptFor } from '../src/jm/prompt-rules.ts'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { narrationBase, submitCurrent, assertLatestSettled } from './support/jm-010-generation-api-checks.mts'
import {
  GENERATION_ASYNC_PROFILE,
  refreshGeneration,
  overridePrompt,
  currentTask,
  invocationSubmitBodies,
  getGeneration,
  generationOf,
  generationResponseOf,
  readBudget,
  submitGeneration,
  type GenerationBase,
} from './support/jm-010-generation-fixtures.mts'
import { createTask, getTask, jmSend, jmTaskPath, updateTask, taskOf } from './support/jm-http-flow.mts'
import { roundResponseOf } from './support/jm-015-round-support.mts'

let env: ApiHttpTestEnvironment
before(async () => {
  env = await startApiHttpTestEnvironment({ batch: 'jm', label: '口播轮次', media: true, models: true })
})
after(async () => {
  await env?.stop()
})

const draft = { kind: 'narration', speed: 4, budget: 600, scene: '安静的米色客厅' }
const rows = [
  { text: '欢迎。欢迎。', duration: 8 },
  { text: '好。', duration: 8 },
]
function path(base: GenerationBase) {
  return jmTaskPath(base.group, base.project.id) + '/' + base.task.id
}
function fields({ task }: GenerationBase) {
  return {
    expectedVersion: task.version,
    name: task.name,
    speed: task.speed,
    budget: task.budget,
    script: task.script,
    scene: task.scene,
  }
}
async function preview(base: GenerationBase) {
  const result = await jmSend(base.ctx, base.group, 'GET', path(base) + '/prompts')
  assert.equal(result.status, 200)
  return result.body as {
    task: { id: string; round_key: string; round_number: number }
    segments: { auto_prompt: string; prompt: string; prompt_override: string | null; editable: boolean }[]
  }
}
// task_reuse.py:66–69 同任务新轮次的键与 tour_camera.py:44 日光分支。
// 原文指纹来自 jm-006-original-word 的独立固定机位算例。首段只区分是否末段。
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const morning = '5cc0c097fa2e208e7c3189fc9f2bd870b6d733e915a120554fcb501bd7fd1723'
const afternoon = '1eb2672a2bf87c74e6726d09ca355c3a3e447072720738de39522c5c2c8269cd'
function roundKey(id: string, pm: boolean) {
  const match = Array.from({ length: 128 }, (_, i) => 'word-round-' + i).find(
    (key) => Boolean(Number.parseInt(digest(id + key)[7]!, 16) % 2) === pm,
  )
  assert.ok(match)
  return match
}
async function restart(base: GenerationBase, pm: boolean) {
  const task = await currentTask(base)
  const key = roundKey(task.id, pm)
  const body = {
    id: task.id,
    mode: 'reuse',
    confirmed: true,
    request_key: key,
    expectedVersion: task.version,
    wardrobe: '白衬衣。',
    segments: rows,
  }
  const start = async () =>
    roundResponseOf(await jmSend(base.ctx, base.group, 'POST', path(base) + '/restart', body))
  const fresh = await start()
  const replay = await start()
  assert.equal(fresh.unchanged, false)
  assert.equal(replay.unchanged, true)
  assert.equal(replay.task.version, fresh.task.version)
  assert.equal(fresh.task.id, task.id)
  assert.equal(fresh.task.round_key, key)
  base.task = await currentTask(base)
  const view = await preview(base)
  assert.equal(view.task.round_key, key)
  const first = view.segments[0]!
  assert.equal(digest(first.auto_prompt), pm ? afternoon : morning)
  assert.ok(first.prompt === first.auto_prompt)
  compare(fresh.task.segments[0]!.prompt, first.prompt)
  compare(replay.task.segments[0]!.prompt, first.prompt)
  compare(base.task.segments[0]!.prompt, first.prompt)
  const result = await jmSend(base.ctx, base.group, 'GET', path(base) + '/edit-script')
  assert.equal(result.status, 200)
  const saved = (result.body as { export: { planned_segments: typeof view.segments } }).export
    .planned_segments
  for (const [i, segment] of view.segments.entries()) {
    compare(saved[i]!.prompt, segment.prompt)
    compare(saved[i]!.auto_prompt, segment.auto_prompt)
  }
  return first.prompt
}
function compare(actual: unknown, expected: string) {
  assert.ok(typeof actual === 'string')
  if (actual !== expected) {
    let firstDifference = 0
    while (expected.charCodeAt(firstDifference) === actual.charCodeAt(firstDifference)) firstDifference++
    assert.fail(`UTF16 offset=${firstDifference} original=${digest(expected)} actual=${digest(actual)}`)
  }
}

test('TS 口播入口按任务和轮次选择日光，忽略旧自动文案并保留手改', () => {
  const segment = { ...rows[0]!, index: 1, prompt: '上一轮缓存' }
  const task = { scene: '安静的米色客厅', wardrobe: '白衬衣。', segments: [segment, rows[1]!] }
  for (const [id, roundKey, expected] of [
    ['jmt_alpha', 'r2', afternoon],
    ['jmt_beta', 'r2', morning],
    ['jmt_beta', 'r1', afternoon],
  ] as const) {
    const context = { ...task, id, roundKey }
    assert.equal(digest(promptFor(context, segment)), expected)
    compare(promptFor(context, { ...segment, prompt_override: '例外手改' }), '例外手改')
  }
})
async function submitAndReopen(base: GenerationBase, expected: string, index: number) {
  const input = {
    segmentIndex: 1,
    expectedVersion: base.task.version,
    idempotencyKey: 'word-generate-' + index,
  }
  const first = generationResponseOf(await submitGeneration(base, input))
  assert.equal(first.replayed, false)
  const bodies = invocationSubmitBodies(base)
  assert.equal(bodies.length, index)
  const { prompt, ...rest } = bodies.at(-1)!.parameters as Record<string, unknown>
  compare(prompt, expected)
  assert.deepEqual(rest, {
    durationSec: 8,
    draft: false,
    watermark: false,
    omniReferenceTaskType: 'reference',
  })
  const before = await readBudget(base)
  assert.equal(before.requests.length, 1)
  assertLatestSettled(before, 1, { resolution: '720p', mode: 'standard', estimated: 800, measured: 80 })
  const restored = generationOf(await getGeneration(base))
  assert.equal(restored.attempts.length, 1)
  compare(restored.attempts[0]!.prompt, expected)
  compare((await preview(base)).segments[0]!.prompt, expected)
  const replay = generationResponseOf(await submitGeneration(base, input))
  assert.equal(replay.replayed, true)
  assert.equal(replay.attempt!.attemptId, first.attempt!.attemptId)
  assert.equal(invocationSubmitBodies(base).length, index)
  const afterBudget = await readBudget(base)
  assert.deepEqual(afterBudget.requests, before.requests)
  assert.deepEqual(afterBudget.ledger_entries, before.ledger_entries)
}

test('同一任务重开与重制，下午及早晨两轮预览与提交一致，各只结算一次', async () => {
  const base = await narrationBase(env, 'word-round', { segments: rows })
  await submitAndReopen(base, await restart(base, true), 1)
  await submitAndReopen(base, await restart(base, false), 2)
})

// unified_save.py:177–190 没有提供编辑列表也不能丢失或错配手改。
test('整单省略 prompt_edits 与空列表同样保护旧提示，明确清空后保存当前轮次全文', async () => {
  const base = await narrationBase(env, 'word-omit', { segments: rows })
  await restart(base, true)
  const { ctx, group, project } = base
  const save = (change: Record<string, unknown>) =>
    updateTask(ctx, group, project, base.task.id, { ...fields(base), ...change })
  base.task = taskOf(await save({ prompt_edits: [{ index: 1, text: '手改第一句' }] }), 200)
  const version = base.task.version
  const changed = [{ text: '换了开头。', duration: 8 }, rows[1]!]
  for (const edit of [
    { segments: changed },
    { segments: [rows[1]] },
    { script: '换了开头。好。' },
    { segments: changed, prompt_edits: [] },
  ]) {
    const refused = await save(edit)
    assert.equal(refused.status, 422)
    assert.equal((refused.body as { code: string }).code, 'JM_SEGMENTS_INVALID')
    const reopened = await currentTask(base)
    assert.equal(reopened.version, version)
    compare(reopened.segments[0]!.prompt, '手改第一句')
  }
  base.task = taskOf(await save({ segments: rows, prompt_edits: [{ index: 1, text: '' }] }), 200)
  const expected = (await preview(base)).segments[0]!.auto_prompt
  assert.equal(digest(expected), afternoon)
  compare(base.task.segments[0]!.prompt, expected)
  base.task = taskOf(await save({ segments: [rows[0], { text: '好了。', duration: 8 }] }), 200)
  compare((await currentTask(base)).segments[0]!.prompt, expected)
  assert.equal(invocationSubmitBodies(base).length, 0)
})

// appearance.py:7 与 unified_save.py:92 的整单锁，独立改段另走 /prompts。
test('已受理未结算时整单锁定，重开查单后仍锁，独立改段不增加调用和结算', async () => {
  const base = await narrationBase(env, 'word-locked', {
    segments: rows,
    profileKey: GENERATION_ASYNC_PROFILE,
  })
  const pending = generationResponseOf(await submitCurrent(base, 1, 'word-pending')).attempt!
  assert.equal(pending.status, 'pending')
  const lock = async () => {
    const task = await currentTask(base)
    for (const extra of [{}, { prompt_edits: [{ index: 2, text: '不应写入' }] }]) {
      const response = await updateTask(base.ctx, base.group, base.project, task.id, {
        ...fields(base),
        name: '不应覆盖',
        ...extra,
      })
      assert.equal(response.status, 409)
      assert.equal((response.body as { code: string }).code, 'JM_TASK_LOCKED')
    }
    const reopened = await currentTask(base)
    assert.equal(reopened.version, task.version)
    assert.equal(reopened.name, task.name)
    assert.equal((await preview(base)).segments[1]!.prompt_override, null)
  }
  await lock()
  const busy = await jmSend(base.ctx, base.group, 'PUT', path(base) + '/prompts', {
    expectedVersion: base.task.version,
    edits: [{ index: 1, text: '等待中的首段' }],
  })
  assert.equal(busy.status, 409)
  assert.equal((busy.body as { code: string }).code, 'JM_SEGMENT_BUSY')
  assert.deepEqual(
    (await preview(base)).segments.map((s) => s.editable),
    [false, true],
  )
  await overridePrompt(base, 2, '等待期间可改其他段')
  compare((await preview(base)).segments[1]!.prompt, '等待期间可改其他段')
  await overridePrompt(base, 2, '')
  const reserved = await readBudget(base)
  assert.equal(reserved.requests.length, 1)
  assert.equal(reserved.requests[0]!.status, 'reserved')
  const attemptId = generationOf(await getGeneration(base)).attempts[0]!.attemptId
  assert.equal(attemptId, pending.attemptId)
  for (let i = 0; i < 2; i++) {
    const refreshed = generationResponseOf(await refreshGeneration(base, { attemptId }))
    assert.equal(refreshed.attempt!.status, 'succeeded')
  }
  await lock()
  const original = (await currentTask(base)).segments[0]!.prompt
  await overridePrompt(base, 1, '已完成允许改提示重做')
  assert.ok((await currentTask(base)).segments[0]!.prompt === original)
  compare((await preview(base)).segments[0]!.prompt, '已完成允许改提示重做')
  await overridePrompt(base, 2, '下一段单独修改')
  compare((await preview(base)).segments[1]!.prompt, '下一段单独修改')
  assert.equal(invocationSubmitBodies(base).length, 1)
  const settled = await readBudget(base)
  assert.equal(settled.requests.length, 1)
  assertLatestSettled(settled, 1, { resolution: '720p', mode: 'standard', estimated: 800, measured: 80 })
})

test('零支出且无成片的历史口播，仅有提交或费用标记也锁定整单', async () => {
  const base = await narrationBase(env, 'word-legacy-lock', { segments: rows })
  const { ctx, group, project } = base
  for (const marker of [
    { status: 'submitted' },
    { status: 'submitting' },
    { status: 'uncertain' },
    { cost: 12 },
    { submitted_at: '2026-12-26T00:00:00Z' },
    { record_key: 'synthetic-prior' },
  ]) {
    const task = taskOf(
      await createTask(ctx, group, project, {
        ...draft,
        name: '历史口播',
        script: '首段。',
        spent: 0,
        segments: [
          { index: 1, text: '首段。', duration: 5, status: 'draft', file: null, cost: 0, ...marker },
        ],
      }),
      201,
    )
    assert.equal(task.spent, 0)
    const result = await updateTask(ctx, group, project, task.id, {
      expectedVersion: task.version,
      name: '覆盖历史',
      script: task.script,
      scene: draft.scene,
      speed: draft.speed,
      budget: draft.budget,
    })
    assert.equal(result.status, 409, JSON.stringify(marker))
    assert.equal((result.body as { code: string }).code, 'JM_TASK_LOCKED')
    const old = taskOf(await getTask(ctx, group, project.id, task.id), 200)
    assert.equal(old.version, task.version)
    assert.deepEqual(old.segments, task.segments)
  }
  assert.equal(invocationSubmitBodies(base).length, 0)
})

// core.py:136–144 与 appearance.py:38–67，按新任务自身的 ID 生成首段。
function firstRoundDigest(id: string, copy: boolean) {
  const pm = Number.parseInt(digest(id + 'r1')[7]!, 16) % 2 === 1
  if (copy) return pm ? afternoon : morning
  return pm
    ? '8f11075d25e6967b32be83063a4032499589ddeb00c6e0446dee2fa7adf42775'
    : '132c6d81d30aa245be7f9afba0420371099ac5659a465122227b054f43f7d830'
}

async function checkStored(base: GenerationBase) {
  const view = await preview(base)
  const returned = base.task
  const reopened = await currentTask(base)
  assert.equal(view.task.id, reopened.id)
  assert.equal(reopened.segments.length, view.segments.length)
  for (const [i, segment] of view.segments.entries()) {
    compare(returned.segments[i]!.prompt, segment.prompt)
    compare(reopened.segments[i]!.prompt, segment.prompt)
  }
  return view
}

test('新建手工分段原始记录、预览与网关使用同一个初始轮次', async () => {
  const base = await narrationBase(env, 'word-create', { segments: rows })
  const view = await checkStored(base)
  assert.equal(view.task.round_key, 'r1')
  const expected = view.segments[0]!.auto_prompt
  assert.equal(digest(expected), firstRoundDigest(base.task.id, false))
  await submitAndReopen(base, expected, 1)
})

test('复制换装用副本 ID 和首轮，源任务的手改及轮次保持原状', async () => {
  const source = await narrationBase(env, 'word-copy', { segments: rows })
  await restart(source, false)
  await overridePrompt(source, 1, '只保留在原任务')
  const response = await jmSend(source.ctx, source.group, 'POST', path(source) + '/copy-appearance', {
    expectedVersion: source.task.version,
    wardrobe: '白衬衣。',
    name: '新任务',
  })
  const child = { ...source, task: taskOf(response, 201) }
  assert.notEqual(child.task.id, source.task.id)
  const view = await checkStored(child)
  assert.equal(view.task.round_key, 'r1')
  assert.equal(view.segments[0]!.prompt_override, null)
  const expected = view.segments[0]!.auto_prompt
  assert.equal(digest(expected), firstRoundDigest(child.task.id, true))
  assert.equal(invocationSubmitBodies(child).length, 0)
  await submitAndReopen(child, expected, 1)
  compare((await currentTask(source)).segments[0]!.prompt, '只保留在原任务')
  assert.equal((await preview(source)).task.round_key, roundKey(source.task.id, false))
})

test('重制后重新规划、保存分段和校准语速保留当前轮次的日光', async () => {
  const base = await narrationBase(env, 'word-replan', { segments: rows, pricing: false, account: 0 })
  base.models.seedProfile(base.group.namespace, {
    purpose: 'speech.analyze',
    profileKey: 'analysis-default',
    displayName: '合成语音分析模型',
    modelId: 'synthetic-speech-analysis-v1',
    provider: 'http',
    capabilities: ['speech.analyze'],
    parameters: {},
  })
  await restart(base, true)
  for (const operation of ['plan', 'segments', 'calibrate']) {
    const request = await jmSend(
      base.ctx,
      base.group,
      operation === 'segments' ? 'PUT' : 'POST',
      path(base) + '/' + operation,
      {
        expectedVersion: base.task.version,
        ...(operation === 'segments' ? { segments: rows } : {}),
      },
    )
    assert.equal(request.status, 200, operation)
    base.task = taskOf(request, 200)
    const view = await checkStored(base)
    assert.ok(view.segments[0]!.auto_prompt.includes('晴天下午的温和自然光线'))
  }
})

test('创建自动规划口播后重开按首轮和自身 ID 渲染，改名不丢手改', async () => {
  const base = await narrationBase(env, 'word-auto')
  const { ctx, group, project } = base
  base.task = taskOf(
    await createTask(ctx, group, project, {
      ...draft,
      script: '欢迎。',
      name: '自动',
      duration_source: 'auto',
      wardrobe: '白衬衣。',
    }),
  )
  const view = await checkStored(base)
  assert.equal(view.task.round_key, 'r1')
  assert.equal(
    view.segments[0]!.auto_prompt.includes('晴天下午的温和自然光线'),
    firstRoundDigest(base.task.id, true) === afternoon,
  )
  await overridePrompt(base, 1, '保留手改')
  base.task = taskOf(
    await updateTask(ctx, group, project, base.task.id, { ...fields(base), name: '只改名称' }),
    200,
  )
  compare((await checkStored(base)).segments[0]!.prompt, '保留手改')
})
