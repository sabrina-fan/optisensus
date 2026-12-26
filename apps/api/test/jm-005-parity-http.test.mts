import { after, before, test } from 'node:test'
import {
  startJmConcurrencyHarness,
  type JmConcurrencyHarness,
} from './support/jm-write-concurrency-fixtures.mts'
import assert from 'node:assert/strict'
import { speechAnalysisEvidence } from './support/mp-006-analysis-fixtures.mts'
import { assertJmError, jmSend, jmTaskPath, taskOf } from './support/jm-http-flow.mts'
import {
  planTask,
  segmentationBase,
  applyReadyLibrary,
  createSegTask,
  legacyLongBody,
  calibrateTask,
  calibrateOf,
  getTaskOf,
  measurementsOf,
  listMeasurements,
} from './support/jm-005-http-flow.mts'

let harness: JmConcurrencyHarness
before(async () => {
  harness = await startJmConcurrencyHarness('即梦语速校准与均衡分段 API')
})
after(async () => {
  await harness?.env.stop()
})

function paceBase(name: string) {
  return segmentationBase(harness.context(), harness.simulator(), name)
}

test('换音色后清除旧测量，保留语速、分段和历史，不自动分析整库', async () => {
  const base = await paceBase('swap')
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const first = await applyReadyLibrary(base, id, 81)
  const { task } = calibrateOf(await calibrateTask(base, id, { expectedVersion: first.version }))
  assert.ok(task.pace_profile)
  const next = await applyReadyLibrary(base, id, 82)
  assert.equal(next.pace_profile, null)
  const saved = taskOf(await getTaskOf(base, id), 200)
  assert.equal(saved.pace_analysis, null)
  assert.equal(saved.speed, task.speed)
  assert.deepEqual(saved.segments, task.segments)
  assert.equal(measurementsOf(await listMeasurements(base, id)).length, 1)
})

test('任务使用音色后只记录测量，重发旧版本不再受理，显式应用才重排', async () => {
  const base = await paceBase('measure')
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const first = await applyReadyLibrary(base, id, 83)
  const measure = () =>
    jmSend(
      base.ctx,
      base.group,
      'POST',
      `${jmTaskPath(base.group, base.project.id)}/${id}/pace-measurements`,
      { expectedVersion: first.version },
    )
  const measured = calibrateOf(await measure()).task
  assert.equal(measured.speed, 6.3)
  assert.equal(measured.pace_profile?.speed, 4.55)
  assert.deepEqual(measured.segments, first.segments)
  assert.deepEqual(measured.timing, first.timing)
  assert.equal((await measure()).status, 409)
  assert.equal(measurementsOf(await listMeasurements(base, id)).length, 1)
  const applied = calibrateOf(await calibrateTask(base, id, { expectedVersion: measured.version })).task
  assert.equal(applied.speed, 4.55)
  assert.equal(applied.timing?.total_seconds, 44)
})

test('按未四舍五入的有效字速判定，15 字不足 2143 毫秒不能按 7 字/秒应用', async (t) => {
  const base = await paceBase('rate')
  t.after(() => base.simulator.setAnalysisScenario(undefined))
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  const first = await applyReadyLibrary(base, id, 84)
  const evidence = speechAnalysisEvidence({ silence: { noiseDb: -40, minDurationMs: 1500 } })
  base.simulator.setAnalysisScenario({
    evidence: {
      ...evidence,
      speechRate: {
        spokenCharacters: 15,
        effectiveMs: 2142,
        excludedPauseMs: 0,
        value: 7,
        wordCount: 3,
        timedWordCount: 3,
      },
    },
  })
  const result = await calibrateTask(base, id, { expectedVersion: first.version })
  assert.equal(result.status, 422)
  assert.equal(taskOf(await getTaskOf(base, id), 200).speed, 6.3)
})

test('整单已花费或后段有回片时拒绝测量、应用和重排，不发分析请求', async () => {
  const base = await paceBase('lock')
  for (const spent of [0, 1]) {
    const segments = [
      { index: 1, text: '甲。', duration: 5, cost: 0, file: null },
      { index: 2, text: '乙。', duration: 5, cost: 0, file: spent ? null : 'clip.mp4' },
    ]
    const task = taskOf(
      await createSegTask(base, legacyLongBody({ spent, segments, script: '甲。乙。' })),
      201,
    )
    const before = base.simulator.requests.length
    const body = { expectedVersion: task.version }
    const path = `${jmTaskPath(base.group, base.project.id)}/${task.id}/pace-measurements`
    for (const response of [
      await jmSend(base.ctx, base.group, 'POST', path, body),
      await calibrateTask(base, task.id, body),
      await planTask(base, task.id, body),
    ]) {
      assertJmError(response, base.group, 409, 'JM_TASK_LOCKED')
    }
    assert.equal(base.simulator.requests.length, before)
    assert.deepEqual(taskOf(await getTaskOf(base, task.id), 200).segments, task.segments)
  }
})

// MP-006 只返回汇总。下列有效毫秒按原版词起止手算，不用静音区间代替词间隔。
test('固定回执对照 14/15 字、1500/1501 毫秒停顿和重叠词的有效时长', async (t) => {
  const base = await paceBase('pause')
  t.after(() => base.simulator.setAnalysisScenario(undefined))
  const common = speechAnalysisEvidence({ silence: { noiseDb: -40, minDurationMs: 1500 } })
  const { id } = taskOf(await createSegTask(base, legacyLongBody()), 201)
  let task = await applyReadyLibrary(base, id, 85)
  const submit = (
    spokenCharacters: number,
    effectiveMs: number,
    excludedPauseMs: number,
    value: number | null,
  ) => {
    const speechRate = {
      spokenCharacters,
      effectiveMs,
      excludedPauseMs,
      value,
      wordCount: 2,
      timedWordCount: 2,
    }
    const review =
      value === null ? { required: true, reasons: ['insufficient_spoken_characters'] } : common.review
    base.simulator.setAnalysisScenario({ evidence: { ...common, speechRate, review } })
    return jmSend(
      base.ctx,
      base.group,
      'POST',
      `${jmTaskPath(base.group, base.project.id)}/${id}/pace-measurements`,
      { expectedVersion: task.version },
    )
  }
  assertJmError(await submit(14, 4500, 0, null), base.group, 422, 'JM_NO_VALID_VOICE')
  assert.equal(taskOf(await getTaskOf(base, id), 200).version, task.version)
  // [0,1500] + [3000,4500]、[3001,4501]、[1000,2500]。
  for (const [effective, excluded, rate, seconds] of [
    [4500, 0, 3.33, 4.5],
    [3300, 1201, 4.55, 3.3],
    [2500, 0, 6, 2.5],
  ] as const) {
    task = calibrateOf(await submit(15, effective, excluded, rate)).task
    assert.equal(task.pace_profile?.speed, rate)
    assert.equal(task.pace_profile?.sample_seconds, seconds)
    assert.equal(task.speed, 6.3)
  }
})
