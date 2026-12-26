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

// Original tour.py factory catalog. Pending optimization refreshes obsolete captions
// without inventing a new route. Paid segments must retain even obsolete captions.
const catalog = [
  ['相关产品生产区', '与选定产品对应的真实生产工序；人员、设备、材料和产品尺度合理，人物在安全参观通道'],
  ['产品检验区', '与本产品对应的成品检验、外观检查与整理桌，动作顺序合理'],
  ['包装与仓库', '与本类产品对应的打包桌、成品箱与货架，通道畅通，堆放有支撑，不用箱子堵路'],
] as const

function obsoleteCatalog(segment: JmSegment): JmSegment {
  return { ...segment, tour: { ...(segment.tour as object), title: '旧标题', description: '已过期说明' } }
}

function assertCatalog(segment: JmSegment, position: number): void {
  const data = segment.tour as Record<string, unknown>
  assert.deepEqual([data.title, data.description], catalog[position])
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
  const firstFrozen = base
    .map(obsoleteCatalog)
    .map((seg, index) =>
      index === 0 ? { ...seg, file: 'synthetic-first.mp4', status: 'complete' } : seg,
    ) as JmSegment[]
  const originalFirst = json(firstFrozen[0] as JmSegment)
  const beforeOthers = firstFrozen.slice(1).map(json)
  const firstResult = optimizeTask(firstFrozen)
  assert.deepEqual(json(firstResult.segments[0] as JmSegment), originalFirst)
  assert.deepEqual(firstResult.unchangedSegments, [0])
  assert.deepEqual(firstResult.updatedSegments, [1, 2])
  assert.ok(!firstResult.updatedSegments.includes(0))
  for (const index of [1, 2]) {
    assertCatalog(firstResult.segments[index]!, index)
    assert.deepEqual(
      routeSignature(firstResult.segments[index] as JmSegment),
      routeSignature(firstFrozen[index] as JmSegment),
    )
    assert.ok(firstResult.updatedSegments.includes(index))
    assert.equal(firstResult.segments[index]?.text, beforeOthers[index - 1]?.text)
    assert.equal(firstResult.segments[index]?.duration, beforeOthers[index - 1]?.duration)
  }
  assert.equal(firstResult.spent, 0)
  validateTourState(settings(), '', firstResult.segments)

  const partial = planned()
    .map(obsoleteCatalog)
    .map((seg, index) => {
      if (index === 0) return { ...seg, file: 'synthetic-first.mp4', status: 'complete' }
      if (index === 1) return { ...seg, cost: 12, status: 'submitted' }
      return seg
    }) as JmSegment[]
  const partialFrozen = partial.slice(0, 2).map(json)
  const partialResult = optimizeTask(partial)
  assert.deepEqual(partialResult.segments.slice(0, 2).map(json), partialFrozen)
  assert.deepEqual(partialResult.updatedSegments, [2])
  assert.deepEqual(partialResult.unchangedSegments, [0, 1])
  assertCatalog(partialResult.segments[2]!, 2)
  assert.deepEqual(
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

test('过时目录恢复原版标题与描述，动作、切镜、镜头与结尾姿态连续，摘要保留原路径', () => {
  const base = planned().map(obsoleteCatalog)
  const snapshotBefore = json({ segments: base } as JmSegment)
  const result = optimizeTask(base)
  assert.deepEqual(result.updatedSegments, [0, 1, 2])
  assert.deepEqual(result.unchangedSegments, [])
  assert.deepEqual(
    [...result.updatedSegments, ...result.unchangedSegments].sort((a, b) => a - b),
    [0, 1, 2],
  )
  for (const index of result.updatedSegments) {
    const before = base[index] as JmSegment
    const after = result.segments[index] as JmSegment
    assertCatalog(after, index)
    assert.deepEqual(routeSignature(after), routeSignature(before))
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

test('已完整路线反复优化保持不变；自适应模式按目标镜头数安排整句硬切', () => {
  const continuous = planned()
  const first = optimizeTask(continuous)
  const second = optimizeTask(first.segments)
  for (const pass of [first, second]) {
    assert.deepEqual(pass.updatedSegments, [])
    assert.deepEqual(pass.unchangedSegments, [0, 1, 2])
    assert.deepEqual(pass.segments, continuous)
  }
  validateTourState(settings(), '', second.segments)
  // 66s rounds to three shots. At 70s the original budget becomes four.
  const adaptive = planned({ shot_pacing: 'adaptive' })
  assert.equal(
    adaptive.filter((seg) => (seg.tour as Record<string, unknown>).cut_policy === 'reframe').length,
    0,
  )
  const fresh = applyTourPlan({
    script: '',
    settings: settings({ shot_pacing: 'adaptive' }),
    segments: threeSegments(),
    rows: rowsOf(),
  })
  assert.equal(fresh.length, 3)
  const optimized = optimizePendingTour({
    kind: 'tour',
    script: '',
    speed: 5,
    spent: 0,
    settings: settings({ shot_pacing: 'adaptive' }),
    segments: adaptive.map((segment, index) => (index === 0 ? { ...segment, duration: 28 } : segment)),
  })
  validateTourState(settings({ shot_pacing: 'adaptive' }), '', optimized.segments)
  assert.equal(optimized.pacing.target, 4)
  assert.equal(optimized.pacing.planned, 4)
  assert.deepEqual(
    optimized.segments.map((seg) => (seg.tour as Record<string, unknown>).cut_policy),
    ['reframe', 'continuous', 'continuous'],
  )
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
