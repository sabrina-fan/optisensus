import './jm-create-replay-http.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startJmConcurrencyHarness } from './support/jm-write-concurrency-fixtures.mts'
import {
  assertJmError,
  generateOf,
  generateTask,
  listTasks,
  taskOf,
  tasksOf,
} from './support/jm-http-flow.mts'
import {
  applyReadyLibrary,
  createSegTask,
  getTaskOf,
  segmentationBase,
  updateTaskOf,
} from './support/jm-005-http-flow.mts'
import { seedBaseProfiles, setBudget, taskCreateBody } from './support/jm-http-narration-fixtures.mts'

test('JM-001 新建默认 600 积分，显式调整和重开不换算平台微元', async (t) => {
  const harness = await startJmConcurrencyHarness('JM-001 积分规划')
  t.after(() => harness.env.stop())
  const simulator = harness.simulator()
  const base = await segmentationBase(harness.context(), simulator, 'creditplan')
  const core = { kind: 'narration', name: '合成口播', script: '河面平静。', budget: 137 }
  const task = taskOf(await createSegTask(base, core), 201)
  assert.equal(task.credit_budget, 600)
  assert.equal(task.budget, 137)
  assert.equal(task.spent, 0)
  for (const credit_budget of [0, -1, 0.5, '600', null, Number.MAX_SAFE_INTEGER + 1]) {
    assertJmError(await createSegTask(base, { ...core, credit_budget }), base.group, 400, 'INVALID_JM_INPUT')
  }
  const explicit = taskOf(await createSegTask(base, { ...core, credit_budget: 19 }), 201)
  assert.equal(explicit.credit_budget, 19)
  const form = { name: core.name, script: core.script, budget: core.budget, speed: 6.3, scene: '' }
  const saved = taskOf(
    await updateTaskOf(base, explicit.id, {
      ...form,
      expectedVersion: explicit.version,
      credit_budget: 731,
    }),
    200,
  )
  assert.equal(saved.credit_budget, 731)
  assert.equal(saved.budget, 137)
  const prior = { ...form, expectedVersion: saved.version, budget: 150 }
  assertJmError(
    await updateTaskOf(base, saved.id, { ...prior, credit_budget: 0 }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  taskOf(await updateTaskOf(base, saved.id, prior), 200)
  const reread = taskOf(await getTaskOf(base, saved.id), 200)
  assert.equal(reread.credit_budget, 731)
  assert.equal(reread.budget, 150)
  assert.equal(reread.spent, 0)
  assert.deepEqual(
    simulator.operations.filter((r) => r.kind === 'submit'),
    [],
  )
})

test('JM-001 新口播仅在缺省语速时采用 6.3，尊重显式规划，预算与编辑仍须明确', async (t) => {
  const harness = await startJmConcurrencyHarness('JM-001 建项缺省')
  t.after(() => harness.env.stop())
  const simulator = harness.simulator()
  const base = await segmentationBase(harness.context(), simulator, 'defaults')
  const core = { kind: 'narration', name: '合成口播', script: '小桥旁的水面泛起波纹。' }
  const draft = { ...core, budget: 137 }
  const saved = taskOf(await createSegTask(base, draft), 201)
  assert.equal(saved.speed, 6.3)
  assert.equal(saved.budget, 137)
  assert.equal(saved.spent, 0)
  assert.equal(saved.timing, null)
  assert.deepEqual(saved.segments, [])
  const planned = taskOf(await createSegTask(base, { ...draft, duration_source: 'auto' }), 201)
  assert.equal(planned.speed, 6.3)
  assert.equal(planned.segments.length, 1)
  assert.equal(planned.segments[0]?.text, core.script)
  assert.ok(planned.timing)
  const manual = taskOf(await createSegTask(base, { ...draft, speed: 4.2 }), 201)
  assert.equal(manual.speed, 4.2)
  for (const invalid of [
    core,
    { ...core, speed: 6.3 },
    { ...draft, budget: 0 },
    { ...draft, speed: null },
    { ...draft, speed: 0 },
    { ...draft, speed: '6.3' },
    { ...draft, kind: 'tour' },
  ]) {
    assertJmError(await createSegTask(base, invalid), base.group, 400, 'INVALID_JM_INPUT')
  }
  assertJmError(
    await updateTaskOf(base, manual.id, {
      expectedVersion: manual.version,
      name: core.name,
      script: core.script,
      scene: '',
      budget: 137,
    }),
    base.group,
    400,
    'INVALID_JM_INPUT',
  )
  const read = taskOf(await getTaskOf(base, manual.id), 200)
  assert.equal(read.speed, 4.2)
  assert.equal(read.version, manual.version)
  assert.equal(taskOf(await getTaskOf(base, saved.id), 200).speed, 6.3)
  assert.deepEqual(
    simulator.operations.filter((row) => row.kind === 'submit'),
    [],
  )
})

test('JM-001 缺省值不改变锁定任务、并发版本冲突与原单回读', async (t) => {
  const harness = await startJmConcurrencyHarness('JM-001 锁定回读')
  t.after(() => harness.env.stop())
  const simulator = harness.simulator()
  const base = await segmentationBase(harness.context(), simulator, 'retained')
  const made = taskOf(
    await createSegTask(base, {
      name: '合成保留',
      kind: 'narration',
      script: '小桥旁有风。',
      budget: 137,
      segments: [
        {
          index: 1,
          text: '锁定段落',
          duration: 5,
          speech_rate: 1,
          status: 'draft',
          cost: 0,
          file: 'old.mp4',
        },
      ],
    }),
    201,
  )
  assert.equal(made.speed, 6.3)
  assert.equal(made.segments.length, 1)
  assertJmError(
    await updateTaskOf(base, made.id, {
      expectedVersion: made.version,
      name: made.name,
      script: made.script,
      scene: '',
      speed: 4.2,
      budget: 137,
    }),
    base.group,
    409,
    'JM_TASK_LOCKED',
  )
  assert.equal(made.budget, 137)
  assert.equal(made.spent, 0)
  const first = taskOf(await getTaskOf(base, made.id), 200)
  assert.equal(first.speed, 6.3)
  assert.deepEqual(first.segments, made.segments)
})

test('JM-001 生成前检查明确尚未提交且后续分段提交将重新核对当前状态', async (t) => {
  const harness = await startJmConcurrencyHarness('JM-001 生成前检查')
  t.after(() => harness.env.stop())
  const simulator = harness.simulator()
  const base = await segmentationBase(harness.context(), simulator, 'generate-check')
  seedBaseProfiles(simulator, base.group.namespace)
  await setBudget(harness.context(), base.group, 'synthetic-video-v1', 'provider_fee_micros', 5_000_000)
  const created = taskOf(
    await createSegTask(base, taskCreateBody({ name: '生成前检查口播', script: '小桥旁的水面泛起波纹。' })),
    201,
  )
  const applied = await applyReadyLibrary(base, created.id, 63)
  const ready = generateOf(
    await generateTask(base.ctx, base.group, base.project.id, applied.id, {
      expectedVersion: applied.version,
    }),
  )
  assert.equal(ready.task.version, applied.version)
  assert.equal(ready.message, '生成前检查通过；尚未提交供应商生成，开始生成时将按当前报价与授权再次确认')
  assert.deepEqual(
    simulator.operations.filter((row) => row.kind === 'submit'),
    [],
  )
})

test('JM-001 长口播自动提示词不挤占输入限额，主保存后重开保留每段', async (t) => {
  const harness = await startJmConcurrencyHarness('JM-001 长口播')
  t.after(() => harness.env.stop())
  const simulator = harness.simulator()
  const base = await segmentationBase(harness.context(), simulator, 'longtask')
  for (const count of [287, 288]) {
    const segments = Array.from({ length: count }, (_, i) => ({
      text: '段' + (i + 1),
      duration: 5 + (i % 2),
    }))
    const form = {
      name: '合成长口播' + count,
      script: segments.map((item) => item.text).join('\n'),
      scene: 'QA-UX 长任务合成场景',
      speed: 4,
      budget: 5000,
    }
    const response = await createSegTask(base, { ...form, kind: 'narration', segments })
    const created = taskOf(response)
    t.diagnostic(
      `${count}段，输入${JSON.stringify(segments).length}字符，展开${JSON.stringify(created.segments).length}字符，响应${Buffer.byteLength(response.text)}字节`,
    )
    assert.ok(JSON.stringify(created.segments).length > 1_000_000)
    assert.deepEqual(
      created.segments.map(({ text, duration }) => ({ text, duration })),
      segments,
    )
    assert.ok(created.segments.every(({ prompt }) => typeof prompt === 'string' && prompt.length > 0))
    const saved = taskOf(
      await updateTaskOf(base, created.id, { ...form, expectedVersion: 1, name: '已保存' + count }),
      200,
    )
    assert.equal(saved.version, 2)
    assert.deepEqual(saved.segments, created.segments)
    const reopened = taskOf(await getTaskOf(base, created.id), 200)
    assert.equal(reopened.name, '已保存' + count)
    assert.deepEqual(reopened.segments, saved.segments)
  }
  assert.deepEqual(
    simulator.operations.filter((r) => r.kind === 'submit'),
    [],
  )
})

test('JM-001 分段数量、输入与提示词展开后的存储上限独立校验，越界不创建或覆盖', async (t) => {
  const harness = await startJmConcurrencyHarness('JM-001 口播边界')
  t.after(() => harness.env.stop())
  const simulator = harness.simulator()
  const base = await segmentationBase(harness.context(), simulator, 'longbound')
  const form = { name: '合成边界', script: '风', scene: '河边', speed: 4, budget: 5000 }
  const create = (segments: unknown, scene = form.scene) =>
    createSegTask(base, { ...form, kind: 'narration', scene, segments })
  const row = { text: '风', duration: 5, note: '' }
  row.note = 'x'.repeat(1_000_000 - JSON.stringify([row]).length)
  const exact = taskOf(await create([row]))
  const scene = '灯'.repeat(16_000)
  const overflow = await create([row], scene)
  assertJmError(overflow, base.group, 422, 'JM_SEGMENTS_INVALID')
  assert.match(overflow.text, /提示词/u)
  const rejected = await updateTaskOf(base, exact.id, { ...form, expectedVersion: 1, scene })
  assertJmError(rejected, base.group, 422, 'JM_SEGMENTS_INVALID')
  const kept = taskOf(await getTaskOf(base, exact.id), 200)
  assert.equal(kept.version, 1)
  assert.equal(kept.scene, form.scene)
  assert.deepEqual(kept.segments, exact.segments)
  const tooLarge = await create([{ ...row, note: row.note + 'x' }])
  assertJmError(tooLarge, base.group, 400, 'INVALID_JM_INPUT')
  assert.match(tooLarge.text, /1000000/u)
  const injected = await create([{ ...row, prompt: '伪造的自动提示词', index: 1 }])
  assertJmError(injected, base.group, 400, 'INVALID_JM_INPUT')
  assert.match(injected.text, /1000000/u)
  const many = Array.from({ length: 2000 }, () => ({ text: '风', duration: 5 }))
  const tooMany = await create([...many, many[0]])
  assertJmError(tooMany, base.group, 400, 'INVALID_JM_INPUT')
  assert.match(tooMany.text, /2000/u)
  assert.deepEqual(
    tasksOf(await listTasks(base.ctx, base.group, base.project)).map((task) => task.id),
    [exact.id],
  )
  const response = await create(many)
  const largest = taskOf(response)
  t.diagnostic(`2000段响应${Buffer.byteLength(response.text)}字节`)
  assert.equal(largest.segments.length, 2000)
  assert.match(String(largest.segments.at(-1)?.prompt), /第2000段/u)
  const saved = taskOf(
    await updateTaskOf(base, largest.id, { ...form, name: '满额保存', expectedVersion: 1 }),
    200,
  )
  assert.equal(saved.version, 2)
  const reopened = taskOf(await getTaskOf(base, largest.id), 200)
  assert.equal(reopened.name, '满额保存')
  assert.deepEqual(reopened.segments, largest.segments)
  assert.deepEqual(
    simulator.operations.filter((r) => r.kind === 'submit'),
    [],
  )
})
