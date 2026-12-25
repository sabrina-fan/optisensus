import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JmError } from '../src/jm/errors.ts'
import { normalizeTourSettings } from '../src/jm/tour/settings.ts'
import { applyTourPlan, validateTourState } from '../src/jm/tour/plan.ts'
import { compareSegments, optimizePendingTour } from '../src/jm/tour/optimize.ts'
import { buildTourRouteSnapshot, snapshotDigest } from '../src/jm/tour/summary.ts'
import type { TourPlanRow } from '../src/jm/tour/types.ts'
import type { JmSegment } from '../src/jm/types.ts'

function settings(overrides: Record<string, unknown> = {}) {
  return normalizeTourSettings({ theme: 'factory', shot_pacing: 'continuous', ...overrides })
}

function threeSegments(): JmSegment[] {
  return [
    {
      index: 0,
      text: '我们先从生产区慢慢走向包装区。一起看看这里的日常流程。',
      duration: 24,
      speech_rate: 4,
      status: 'draft',
      cost: 0,
      file: null,
    },
    {
      index: 1,
      text: '然后走到检验区看看成品。这里每件产品都会认真检查。',
      duration: 22,
      speech_rate: 4,
      status: 'draft',
      cost: 0,
      file: null,
    },
    {
      index: 2,
      text: '最后在仓库里整理好纸箱。和大家一起完成今天的参观。',
      duration: 20,
      speech_rate: 4,
      status: 'draft',
      cost: 0,
      file: null,
    },
  ] as JmSegment[]
}

function rowsOf(): TourPlanRow[] {
  return [
    { area: 'production', movement: 'stay', ending_pose: 'auto' },
    { area: 'inspection', movement: 'stay', ending_pose: 'auto' },
    { area: 'packing', movement: 'stay', ending_pose: 'auto' },
  ] as TourPlanRow[]
}

function planned(extra: Record<string, unknown> = {}): JmSegment[] {
  return applyTourPlan({
    script: '',
    settings: settings(extra),
    segments: threeSegments(),
    rows: rowsOf(),
  })
}

function routeSignature(seg: JmSegment): Record<string, unknown> {
  const data = seg.tour as Record<string, unknown>
  return {
    theme: data.theme,
    area: data.area,
    movement: data.movement,
    end_area: data.end_area,
    cut_policy: data.cut_policy,
    shot_end_area: data.shot_end_area,
    ending_pose: data.ending_pose,
    outfit_mode: data.outfit_mode,
    camera: data.camera,
  }
}

function json(seg: JmSegment): Record<string, unknown> {
  const clone: Record<string, unknown> = JSON.parse(JSON.stringify(seg))
  return clone
}

function assertNoPendingError(fn: () => unknown): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof JmError)
    assert.equal(error.code, 'JM_TOUR_NO_PENDING')
    assert.equal(error.message, '没有未生成的片段；已付费片段请预览后再决定是否重新制作')
    return true
  })
}

function optimizeTask(segments: JmSegment[], spent = 0, kind = 'tour') {
  return optimizePendingTour({
    kind,
    script: '',
    speed: 5,
    spent,
    settings: settings(),
    segments,
  })
}

test('仅优化未生成段：首段已生成、部分生成与全部分段已有视频的范围和冻结保护', () => {
  const base = planned()
  const firstFrozen = base.map((seg, index) =>
    index === 0 ? { ...seg, file: 'synthetic-first.mp4', status: 'complete' } : seg,
  ) as JmSegment[]
  const originalFirst = json(firstFrozen[0] as JmSegment)
  const beforeOthers = firstFrozen.slice(1).map(json)
  const firstResult = optimizeTask(firstFrozen)
  assert.deepEqual(json(firstResult.segments[0] as JmSegment), originalFirst)
  assert.deepEqual(firstResult.unchangedSegments.includes(0) ? [0] : [], [0])
  assert.ok(!firstResult.updatedSegments.includes(0))
  for (const index of [1, 2]) {
    assert.notDeepEqual(
      routeSignature(firstResult.segments[index] as JmSegment),
      routeSignature(firstFrozen[index] as JmSegment),
    )
    assert.ok(firstResult.updatedSegments.includes(index))
    assert.equal(firstResult.segments[index]?.text, beforeOthers[index - 1]?.text)
    assert.equal(firstResult.segments[index]?.duration, beforeOthers[index - 1]?.duration)
  }
  assert.equal(firstResult.spent, 0)
  validateTourState(settings(), '', firstResult.segments)

  const partial = planned().map((seg, index) => {
    if (index === 0) return { ...seg, file: 'synthetic-first.mp4', status: 'complete' }
    if (index === 1) return { ...seg, cost: 12, status: 'submitted' }
    return seg
  }) as JmSegment[]
  const partialFrozen = partial.slice(0, 2).map(json)
  const partialResult = optimizeTask(partial)
  assert.deepEqual(partialResult.segments.slice(0, 2).map(json), partialFrozen)
  assert.deepEqual(partialResult.updatedSegments, [2])
  assert.deepEqual(partialResult.unchangedSegments, [0, 1])
  assert.notDeepEqual(
    routeSignature(partialResult.segments[2] as JmSegment),
    routeSignature(partial[2] as JmSegment),
  )
  validateTourState(settings(), '', partialResult.segments)

  const allFrozen = planned().map((seg) => ({ ...seg, file: 'ready.mp4', status: 'complete' })) as JmSegment[]
  const frozenCopy = allFrozen.map(json)
  const beforeSpent = 88
  assertNoPendingError(() => optimizeTask(allFrozen, beforeSpent))
  assert.deepEqual(allFrozen.map(json), frozenCopy)
  assert.throws(
    () => optimizeTask(base, 0, 'narration'),
    (error: unknown) =>
      error instanceof JmError &&
      error.code === 'JM_TOUR_NOT_ENABLED' &&
      error.message === '此功能用于场景带看模式',
  )
})

test('优化后路线实际变化且保持动作、切镜、镜头与结尾姿态连续，摘要保留原路径', () => {
  const base = planned()
  const snapshotBefore = json({ segments: base } as JmSegment)
  const result = optimizeTask(base)
  assert.ok(result.updatedSegments.length >= 1)
  assert.deepEqual(
    [...result.updatedSegments, ...result.unchangedSegments].sort((a, b) => a - b),
    [0, 1, 2],
  )
  for (const index of result.updatedSegments) {
    const before = base[index] as JmSegment
    const after = result.segments[index] as JmSegment
    assert.notDeepEqual(routeSignature(after), routeSignature(before))
    assert.equal(after.text, before.text)
    assert.equal(after.duration, before.duration)
    assert.equal(after.speech_rate, before.speech_rate)
    assert.equal(after.status, 'draft')
    assert.equal(after.cost, 0)
    assert.equal(after.file, null)
  }
  validateTourState(settings(), '', result.segments)
  const last = result.segments.at(-1) as JmSegment
  assert.equal((last.tour as Record<string, unknown>).movement, 'stay')
  assert.ok(['continuous', 'reframe'].includes(String((last.tour as Record<string, unknown>).cut_policy)))
  assert.deepEqual(json({ segments: base } as JmSegment), snapshotBefore)
  assert.ok(result.pacing.duration > 0)
  assert.equal(result.pacing.target >= 1, true)
})

test('连续优化可逐次得到不同路线并保留有效镜头；自适应模式按目标镜头数安排整句硬切', () => {
  const continuous = planned()
  const first = optimizeTask(continuous)
  const second = optimizeTask(first.segments)
  assert.ok(first.updatedSegments.length >= 1)
  assert.ok(second.updatedSegments.length >= 1)
  assert.notDeepEqual(first.segments.map(routeSignature), second.segments.map(routeSignature))
  validateTourState(settings(), '', second.segments)
  const adaptive = planned({ shot_pacing: 'adaptive' })
  const fresh = applyTourPlan({
    script: '',
    settings: settings({ shot_pacing: 'adaptive' }),
    segments: threeSegments(),
    rows: rowsOf(),
  })
  assert.equal(fresh.length, 3)
  const optimized = optimizeTask(adaptive)
  validateTourState(settings({ shot_pacing: 'adaptive' }), '', optimized.segments)
  assert.ok(optimized.segments.some((seg) => (seg.tour as Record<string, unknown>).cut_policy === 'reframe'))
})

test('原路线快照、片段摘要、摘要哈希与更新/未更新比较可稳定回读', () => {
  const base = planned()
  const snapshot = buildTourRouteSnapshot({
    taskId: 'jmt_synthetic',
    taskVersion: 3,
    routeVersion: 1,
    source: 'initial',
    settings: settings(),
    script: '',
    segments: base,
  })
  assert.equal(snapshot.kind, 'tour_route')
  assert.equal(snapshot.task_id, 'jmt_synthetic')
  assert.equal(snapshot.task_version, 3)
  assert.equal(snapshot.route_version, 1)
  const summaries = snapshot.segments as Record<string, unknown>[]
  assert.equal(summaries.length, 3)
  assert.equal(summaries[0]?.text, base[0]?.text)
  assert.equal(summaries[0]?.duration, 24)
  assert.equal(summaries[0]?.route, '相关产品生产区 · 区域内自然活动')
  assert.ok(String(summaries[0]?.sound).length > 0)
  assert.ok(Array.isArray(summaries[0]?.shots))
  assert.equal(snapshot.digest, snapshotDigest(snapshot))
  const optimized = optimizeTask(base)
  const changed = compareSegments(base, optimized.segments)
  assert.deepEqual(changed.updatedSegments, optimized.updatedSegments)
  assert.deepEqual(changed.unchangedSegments, optimized.unchangedSegments)
  const summaryBefore = summaries[0] as Record<string, unknown>
  assert.equal(summaryBefore.text, base[0]?.text)
  assert.equal(
    (optimized.segments[0]!.tour as Record<string, unknown>).area,
    (base[0]!.tour as Record<string, unknown>).area,
  )
  assert.ok(snapshotDigest(snapshot).length === 64)
})
