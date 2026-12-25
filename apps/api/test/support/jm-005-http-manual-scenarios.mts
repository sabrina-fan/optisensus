import assert from 'node:assert/strict'
import { assertJmError, taskOf } from './jm-http-flow.mts'
import type { NarrationBase } from './jm-http-narration-fixtures.mts'
import type { JmTaskView } from './jm-http-types.mts'
import {
  applyReadyLibrary,
  calibrateOf,
  calibrateTask,
  createSegTask,
  getTaskOf,
  saveSegments,
  segmentationBody,
  SCRIPT_LONG,
  updateTaskOf,
} from './jm-005-http-flow.mts'
import { assertSegments, errorMessage } from './jm-005-http-scenario-asserts.mts'

async function createManualSource(base: NarrationBase): Promise<{
  created: JmTaskView
  first: Record<string, unknown>
  second: Record<string, unknown>
}> {
  const created = taskOf(
    await createSegTask(
      base,
      segmentationBody({
        script: SCRIPT_LONG,
        speed: 6.3,
        duration_source: 'auto',
        expected_seconds: null,
      }),
    ),
    201,
  )
  const first = created.segments[0] as Record<string, unknown>
  const second = created.segments[1] as Record<string, unknown>
  return { created, first, second }
}

async function saveManualPart(
  base: NarrationBase,
  created: JmTaskView,
  first: Record<string, unknown>,
  second: Record<string, unknown>,
): Promise<JmTaskView> {
  const edited = await saveSegments(base, created.id, {
    expectedVersion: 1,
    segments: [
      { text: first.text, duration: first.duration },
      { text: second.text, duration: 12 },
    ],
  })
  const saved = taskOf(edited, 200)
  assert.equal(saved.version, 2)
  assert.equal(saved.script, created.script)
  assert.equal(saved.segments.length, 2)
  assert.equal(saved.segments[0]?.duration, 29)
  assert.equal('manual' in (saved.segments[0] as object), false)
  assert.equal(saved.segments[1]?.duration, 12)
  assert.equal(saved.segments[1]?.text, second.text)
  assert.equal(saved.segments[1]?.manual, true)
  assert.equal(saved.segments[1]?.speech_rate, 1.67)
  assert.deepEqual(saved.timing, {
    source: '手动分段，分镜保持',
    total_seconds: 41,
    segments: 2,
    speech_rate: 4.88,
  })
  const readback = taskOf(await getTaskOf(base, created.id), 200)
  assert.deepEqual(readback.segments, saved.segments)
  assert.deepEqual(readback.timing, saved.timing)
  const same = taskOf(
    await saveSegments(base, created.id, {
      expectedVersion: 2,
      segments: [
        { text: first.text, duration: first.duration },
        { text: second.text, duration: 12 },
      ],
    }),
    200,
  )
  assert.equal(same.version, 2)
  assert.deepEqual(same.segments, saved.segments)
  return saved
}

async function assertManualValidation(
  base: NarrationBase,
  created: JmTaskView,
  first: Record<string, unknown>,
): Promise<void> {
  const invalidDuration = await saveSegments(base, created.id, {
    expectedVersion: 2,
    segments: [{ text: first.text, duration: 4 }],
  })
  assertJmError(invalidDuration, base.group, 422, 'JM_SEGMENTS_INVALID')
  assert.equal(errorMessage(invalidDuration), '第1段须有台词，时长为5—30整秒')
  const emptySegments = await saveSegments(base, created.id, { expectedVersion: 2, segments: [] })
  assertJmError(emptySegments, base.group, 422, 'JM_SEGMENTS_INVALID')
  assert.equal(errorMessage(emptySegments), '分段数量须为1—200段')
  assertJmError(
    await saveSegments(base, created.id, {
      expectedVersion: 1,
      segments: [{ text: first.text, duration: 5 }],
    }),
    base.group,
    409,
    'JM_TASK_CONFLICT',
  )
}

async function recalculatePreservingManual(
  base: NarrationBase,
  created: JmTaskView,
  saved: JmTaskView,
  second: Record<string, unknown>,
): Promise<void> {
  const recalculated = taskOf(
    await updateTaskOf(base, created.id, {
      name: saved.name,
      script: saved.script,
      scene: saved.scene,
      speed: 6,
      budget: saved.budget,
      expectedVersion: 2,
      duration_source: 'auto',
      expected_seconds: null,
    }),
    200,
  )
  assert.equal(recalculated.version, 3)
  assert.equal(recalculated.speed, 6)
  assertSegments(recalculated.segments, [30, 12])
  assert.equal('manual' in (recalculated.segments[0] as object), false)
  assert.equal(recalculated.segments[1]?.manual, true)
  assert.equal(recalculated.segments[1]?.text, second.text)
  assert.deepEqual(recalculated.timing, {
    source: '按文案与正常语速估算，已保留手动分段，完整句子优先',
    total_seconds: 42,
    segments: 2,
    speech_rate: 4.76,
  })
}

async function calibratePreservingManual(
  base: NarrationBase,
  created: JmTaskView,
  second: Record<string, unknown>,
): Promise<void> {
  const afterApply = await applyReadyLibrary(base, created.id, 73)
  assert.equal(afterApply.version, 4)
  const calibrated = calibrateOf(
    await calibrateTask(base, created.id, { expectedVersion: afterApply.version }),
  )
  assert.equal(calibrated.task.version, 5)
  assert.equal(calibrated.task.speed, 4.55)
  assertSegments(calibrated.task.segments, [29, 11, 12])
  assert.equal('manual' in (calibrated.task.segments[0] as object), false)
  assert.equal(calibrated.task.segments[2]?.manual, true)
  assert.equal(calibrated.task.segments[2]?.text, second.text)
  assert.deepEqual(calibrated.task.timing, {
    source: '按文案与正常语速估算，已保留手动分段，完整句子优先',
    total_seconds: 52,
    segments: 3,
    speech_rate: 3.85,
  })
  const finalReadback = taskOf(await getTaskOf(base, created.id), 200)
  assert.deepEqual(finalReadback.segments, calibrated.task.segments)
  assert.equal(finalReadback.segments[2]?.manual, true)
}

export async function manualSegmentsScenario(base: NarrationBase): Promise<void> {
  const { created, first, second } = await createManualSource(base)
  const saved = await saveManualPart(base, created, first, second)
  await assertManualValidation(base, created, first)
  await recalculatePreservingManual(base, created, saved, second)
  await calibratePreservingManual(base, created, second)
}
