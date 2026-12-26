import assert from 'node:assert/strict'
import { normalizeTourSettings } from '../../src/jm/tour/settings.ts'
import type { JmJsonObject } from '../../src/jm/types.ts'
import { validateTourState } from '../../src/jm/tour/plan.ts'
import type { JmTaskView } from './jm-http-types.mts'
import { createTask, jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import { LOCKED_MESSAGE, assertSafeValidation, taskSettings, toursOf } from './jm-007-tour-http-assert.mts'
import {
  TOUR_SCRIPT,
  createTourTask,
  freezeSegment,
  getTourTask,
  jsonOf,
  optimizeTour,
  readHistory,
  readTour,
  routeSignatureOf,
  saveTour,
  snapshotOf,
  snapshotSegments,
  tourDetailOf,
  tourRows,
  type TourBase,
} from './jm-007-tour-http-flow.mts'

function taskSegmentsJson(task: JmTaskView): JmJsonObject[] {
  return jsonOf(task.segments as unknown as JmJsonObject[])
}

async function assertFirstFrozenLocks(base: TourBase, created: JmTaskView, plannedTask: JmTaskView) {
  const firstFrozen = await freezeSegment(base, plannedTask, 0)
  const beforeFirst = jsonOf(firstFrozen.segments)
  const detailBefore = tourDetailOf(await readTour(base, created.id))
  assert.equal(toursOf(firstFrozen).locked, true)
  assert.deepEqual(toursOf(firstFrozen).frozen_segments, [0])
  assert.deepEqual(toursOf(firstFrozen).pending_segments, [1, 2])
  const lockedSave = await saveTour(base, created.id, {
    expectedVersion: firstFrozen.version,
    plan: tourRows(),
  })
  assertSafeValidation(lockedSave, { status: 409, code: 'JM_TASK_LOCKED', message: LOCKED_MESSAGE })
  const lockedUpdate = await jmSend(
    base.ctx,
    base.group,
    'PUT',
    `${jmTaskPath(base.group, base.project.id)}/${created.id}`,
    {
      name: firstFrozen.name,
      script: TOUR_SCRIPT,
      scene: firstFrozen.scene,
      speed: firstFrozen.speed,
      budget: firstFrozen.budget,
      expectedVersion: firstFrozen.version,
    },
  )
  assertSafeValidation(lockedUpdate, { status: 409, code: 'JM_TASK_LOCKED', message: LOCKED_MESSAGE })
  const lockedReplan = await jmSend(
    base.ctx,
    base.group,
    'POST',
    `${jmTaskPath(base.group, base.project.id)}/${created.id}/plan`,
    { expectedVersion: firstFrozen.version },
  )
  assertSafeValidation(lockedReplan, { status: 409, code: 'JM_TASK_LOCKED', message: LOCKED_MESSAGE })
  return { firstFrozen, beforeFirst, detailBefore }
}

function assertOptimizedSegments(optimized: JmTaskView, beforeFirst: Record<string, unknown>[]): void {
  assert.deepEqual(jsonOf(optimized.segments[0]), beforeFirst[0])
  for (const index of [1, 2]) {
    assert.deepEqual(routeSignatureOf(optimized.segments[index]!), routeSignatureOf(beforeFirst[index]!))
    assert.ok(
      String(optimized.segments[index]!.prompt).includes('【跨段服装】本段沿用第一段同一套实体衣服。'),
    )
    assert.ok(!String(beforeFirst[index]!.prompt).includes('【跨段服装】'))
    assert.equal(optimized.segments[index]!.text, beforeFirst[index]!.text)
    assert.equal(optimized.segments[index]!.duration, beforeFirst[index]!.duration)
  }
  validateTourState(normalizeTourSettings(taskSettings(optimized)), TOUR_SCRIPT, taskSegmentsJson(optimized))
}

function assertOptimizedHistory(
  optimizedDetail: Record<string, unknown>,
  detailBefore: Record<string, unknown>,
): void {
  assert.equal(Number(optimizedDetail.route_version), Number(detailBefore.route_version) + 1)
  const optimizedSummaries = snapshotSegments(optimizedDetail)
  const beforeSummaries = snapshotSegments(detailBefore)
  assert.equal(optimizedSummaries[0]!.frozen, true)
  assert.equal(optimizedSummaries[0]!.has_file, true)
  assert.equal(optimizedSummaries[0]!.route, beforeSummaries[0]!.route)
  assert.equal(optimizedSummaries[1]!.route, beforeSummaries[1]!.route)
  const optimizeOp = (optimizedDetail.operations as Record<string, unknown>[])[0]!
  assert.equal(optimizeOp.kind, 'optimize_pending')
  assert.deepEqual(optimizeOp.updated_segments, [1, 2])
  assert.deepEqual(optimizeOp.unchanged_segments, [0])
  const originalVersion = (optimizedDetail.route_versions as Record<string, unknown>[]).find(
    (version) => version.route_version === detailBefore.route_version,
  )
  assert.deepEqual(
    (originalVersion!.snapshot as Record<string, unknown>).digest,
    snapshotOf(detailBefore).digest,
  )
}

async function assertFirstOptimize(
  base: TourBase,
  created: JmTaskView,
  firstFrozen: JmTaskView,
  beforeFirst: Record<string, unknown>[],
  detailBefore: Record<string, unknown>,
): Promise<JmTaskView> {
  const optimizedResponse = await optimizeTour(base, created.id, firstFrozen.version)
  assert.equal(optimizedResponse.status, 200, optimizedResponse.text)
  const optimizedBody = optimizedResponse.body as Record<string, unknown>
  assert.deepEqual(optimizedBody.updated_segments, [1, 2])
  assert.deepEqual(optimizedBody.unchanged_segments, [0])
  const optimized = optimizedBody.task as JmTaskView
  assertOptimizedSegments(optimized, beforeFirst)
  assertOptimizedHistory(optimizedBody.tour as Record<string, unknown>, detailBefore)
  return optimized
}

async function assertSecondOptimize(
  base: TourBase,
  created: JmTaskView,
  optimized: JmTaskView,
  beforeFirst: Record<string, unknown>[],
): Promise<void> {
  const secondResponse = await optimizeTour(base, created.id, optimized.version)
  assert.equal(secondResponse.status, 200, secondResponse.text)
  const second = secondResponse.body as Record<string, unknown>
  const secondTask = second.task as JmTaskView
  assert.deepEqual(second.updated_segments, [])
  assert.deepEqual(second.unchanged_segments, [0, 1, 2])
  assert.deepEqual(jsonOf(secondTask.segments[0]), beforeFirst[0])
  assert.deepEqual(secondTask.segments, optimized.segments)
  validateTourState(
    normalizeTourSettings(taskSettings(secondTask)),
    TOUR_SCRIPT,
    taskSegmentsJson(secondTask),
  )
}

async function assertPartialFrozenScenario(base: TourBase): Promise<void> {
  const partialTask = await createTourTask(base, { name: '合成部分生成带看任务' })
  const partialPlan = await saveTour(base, partialTask.id, { expectedVersion: 1, plan: tourRows() })
  assert.equal(partialPlan.status, 200, partialPlan.text)
  const partialPlanned = (partialPlan.body as Record<string, unknown>).task as JmTaskView
  const partialFrozen = await freezeSegment(base, partialPlanned, 1)
  const beforePartial = jsonOf(partialFrozen.segments)
  const partialResponse = await optimizeTour(base, partialTask.id, partialFrozen.version)
  assert.equal(partialResponse.status, 200, partialResponse.text)
  const partialBody = partialResponse.body as Record<string, unknown>
  assert.deepEqual(partialBody.updated_segments, [])
  assert.deepEqual(partialBody.unchanged_segments, [0, 1, 2])
  const partialOptimized = partialBody.task as JmTaskView
  assert.deepEqual(jsonOf(partialOptimized.segments), beforePartial)
  for (const index of [0, 2]) {
    assert.deepEqual(
      routeSignatureOf(partialOptimized.segments[index]!),
      routeSignatureOf(beforePartial[index]!),
    )
  }
  validateTourState(
    normalizeTourSettings(taskSettings(partialOptimized)),
    TOUR_SCRIPT,
    taskSegmentsJson(partialOptimized),
  )
  const lockedPartialSave = await saveTour(base, partialTask.id, {
    expectedVersion: partialOptimized.version,
    tour_settings: { style: 'warm' },
  })
  assertSafeValidation(lockedPartialSave, { status: 409, code: 'JM_TASK_LOCKED', message: LOCKED_MESSAGE })
}

export async function tourOptimizePendingScenario(base: TourBase): Promise<void> {
  const created = await createTourTask(base)
  const plannedResponse = await saveTour(base, created.id, { expectedVersion: 1, plan: tourRows() })
  assert.equal(plannedResponse.status, 200, plannedResponse.text)
  const plannedTask = (plannedResponse.body as Record<string, unknown>).task as JmTaskView
  assert.equal(plannedTask.version, 2)
  const first = await assertFirstFrozenLocks(base, created, plannedTask)
  const optimized = await assertFirstOptimize(
    base,
    created,
    first.firstFrozen,
    first.beforeFirst,
    first.detailBefore,
  )
  await assertSecondOptimize(base, created, optimized, first.beforeFirst)
  await assertPartialFrozenScenario(base)
}

async function freezeAllSegments(base: TourBase): Promise<{
  task: JmTaskView
  before: Record<string, unknown>[]
  detailBefore: Record<string, unknown>
}> {
  const created = await createTourTask(base, { name: '合成全量生成带看任务' })
  const planned = await saveTour(base, created.id, { expectedVersion: 1, plan: tourRows() })
  assert.equal(planned.status, 200, planned.text)
  let task = (planned.body as Record<string, unknown>).task as JmTaskView
  for (const index of [0, 1, 2]) task = await freezeSegment(base, task, index)
  assert.equal(toursOf(task).locked, true)
  assert.deepEqual(toursOf(task).frozen_segments, [0, 1, 2])
  assert.deepEqual(toursOf(task).pending_segments, [])
  const before = jsonOf(task.segments)
  const detailBefore = tourDetailOf(await readTour(base, created.id))
  assert.equal(detailBefore.locked, true)
  const summaries = detailBefore.segments as Record<string, unknown>[]
  assert.ok(summaries.every((summary) => summary.frozen === true && summary.has_file === true))
  assert.ok(snapshotSegments(detailBefore).every((summary) => summary.frozen === false))
  return { task, before, detailBefore }
}

async function assertFrozenRejections(
  base: TourBase,
  task: JmTaskView,
  before: Record<string, unknown>[],
  detailBefore: Record<string, unknown>,
): Promise<void> {
  const rejected = await optimizeTour(base, task.id, task.version)
  assertSafeValidation(rejected, {
    status: 409,
    code: 'JM_TOUR_NO_PENDING',
    message: '没有未生成的片段；已付费片段请预览后再决定是否重新制作',
  })
  const afterRejected = await getTourTask(base, task.id)
  assert.equal(afterRejected.version, task.version)
  assert.deepEqual(jsonOf(afterRejected.segments), before)
  const lockedSave = await saveTour(base, task.id, {
    expectedVersion: task.version,
    tour_settings: { style: 'warm' },
    plan: tourRows(),
  })
  assertSafeValidation(lockedSave, { status: 409, code: 'JM_TASK_LOCKED', message: LOCKED_MESSAGE })
  const afterLocked = await getTourTask(base, task.id)
  assert.equal(afterLocked.version, task.version)
  assert.deepEqual(jsonOf(afterLocked.segments), before)
  const historyResponse = await readHistory(base, task.id)
  const history = historyResponse.body as Record<string, unknown>
  assert.equal(history.route_version, detailBefore.route_version)
  assert.equal((history.operations as unknown[]).length, 2)
  assert.equal((history.route_versions as unknown[]).length, 2)
}

async function assertNarrationRejected(base: TourBase): Promise<void> {
  const narration = taskOf(
    await createTask(base.ctx, base.group, base.project.id, {
      name: '合成口播任务',
      kind: 'narration',
      script: '合成口播文案。',
      speed: 4,
      budget: 100,
      modelProfileKey: null,
      modelParameters: {},
    }),
    201,
  )
  const narrationOptimize = await optimizeTour(base, narration.id, 1)
  assertSafeValidation(narrationOptimize, {
    status: 409,
    code: 'JM_TOUR_NOT_ENABLED',
    message: '此功能用于场景带看模式',
  })
  const narrationSave = await saveTour(base, narration.id, { expectedVersion: 1 })
  assertSafeValidation(narrationSave, {
    status: 409,
    code: 'JM_TOUR_NOT_ENABLED',
    message: '此功能用于场景带看模式',
  })
}

export async function tourAllGeneratedScenario(base: TourBase): Promise<void> {
  const state = await freezeAllSegments(base)
  await assertFrozenRejections(base, state.task, state.before, state.detailBefore)
  await assertNarrationRejected(base)
}
