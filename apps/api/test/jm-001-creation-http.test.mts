import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startJmConcurrencyHarness } from './support/jm-write-concurrency-fixtures.mts'
import { assertJmError, taskOf } from './support/jm-http-flow.mts'
import { createSegTask, getTaskOf, segmentationBase, updateTaskOf } from './support/jm-005-http-flow.mts'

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
