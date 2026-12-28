import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JmError } from '../src/jm/errors.ts'
import { optimizePendingTour } from '../src/jm/tour/optimize.ts'
import { applyTourPlan } from '../src/jm/tour/plan.ts'
import { normalizeTourSettings } from '../src/jm/tour/settings.ts'
import { buildTourRouteSnapshot } from '../src/jm/tour/summary.ts'
import { prepareTourSegments } from '../src/jm/tour-task.ops.ts'
import type { TourSettings } from '../src/jm/tour/types.ts'
import type { JmSegment } from '../src/jm/types.ts'

const script = '我们先从生产区慢慢介绍流程。然后到检验区看看成品。'

function settings(overrides: Record<string, unknown> = {}): TourSettings {
  return normalizeTourSettings({ theme: 'factory', shot_pacing: 'continuous', ...overrides })
}

function bare(text: string, duration: number): JmSegment {
  return {
    index: 0,
    text,
    duration,
    speech_rate: 4,
    status: 'draft',
    cost: 0,
    file: null,
  } as JmSegment
}

function planned(): JmSegment[] {
  return applyTourPlan({
    script,
    settings: settings(),
    segments: [
      bare('我们先从生产区慢慢介绍流程。这里每天都在运转。', 20),
      bare('然后到检验区看看成品。每件都会认真检查。', 20),
    ],
    rows: [
      {
        area: 'production',
        movement: 'stay',
        outfit_mode: 'custom',
        outfit_custom: '蓝色工装',
        notes: '生产区补充说明',
        camera: 'selfie',
      },
      { area: 'inspection', movement: 'stay', outfit_mode: 'base', notes: '检验区补充说明' },
    ],
  })
}

function tourOf(segment: JmSegment): Record<string, unknown> {
  return segment.tour as Record<string, unknown>
}

test('局部改时长和重排台词时，原分段的服装、备注、机位和区域跟着原句走', () => {
  const base = planned()
  const current = settings()
  const durationOnly = base.map((segment, index) =>
    index === 1 ? { ...segment, duration: 18 } : { ...segment },
  )
  const edited = prepareTourSegments({
    task: { script, speed: 4, segments: base },
    previousSettings: current,
    nextSettings: current,
    nextScript: script,
    nextSpeed: 4,
    segments: durationOnly,
    segmentsChanged: true,
    source: 'save_segments',
  })
  assert.equal(tourOf(edited[0]!).area, 'production')
  assert.equal(tourOf(edited[0]!).outfit_mode, 'custom')
  assert.equal(tourOf(edited[0]!).outfit_custom, '蓝色工装')
  assert.equal(tourOf(edited[0]!).notes, '生产区补充说明')
  assert.equal(tourOf(edited[0]!).camera, 'selfie')
  assert.equal(edited[1]!.duration, 18)
  assert.equal(tourOf(edited[1]!).area, 'inspection')
  assert.equal(tourOf(edited[1]!).notes, '检验区补充说明')

  const reordered = prepareTourSegments({
    task: { script, speed: 4, segments: base },
    previousSettings: current,
    nextSettings: current,
    nextScript: script,
    nextSpeed: 4,
    segments: [1, 0].map((from, index) => {
      const source = base[from]!
      return {
        index,
        text: source.text,
        duration: source.duration,
        speech_rate: source.speech_rate,
        status: 'draft',
        cost: 0,
        file: null,
      } as JmSegment
    }),
    segmentsChanged: true,
    source: 'save_segments',
  })
  assert.equal(reordered[0]!.text, base[1]!.text)
  assert.equal(tourOf(reordered[0]!).area, 'inspection')
  assert.equal(tourOf(reordered[0]!).notes, '检验区补充说明')
  assert.equal(reordered[1]!.text, base[0]!.text)
  assert.equal(tourOf(reordered[1]!).area, 'production')
  assert.equal(tourOf(reordered[1]!).outfit_mode, 'custom')
  assert.equal(tourOf(reordered[1]!).outfit_custom, '蓝色工装')
  assert.equal(tourOf(reordered[1]!).notes, '生产区补充说明')
  assert.equal(tourOf(reordered[1]!).camera, 'selfie')
})

test('局部保存路线时，未提交的服装和补充要求保持；显式清空自定义服装仍拒绝', () => {
  const base = planned()
  const kept = applyTourPlan({
    script,
    settings: settings(),
    segments: base,
    rows: [
      { area: 'production', movement: 'stay' },
      { area: 'inspection', movement: 'stay' },
    ],
  })
  assert.equal(tourOf(kept[0]!).outfit_mode, 'custom')
  assert.equal(tourOf(kept[0]!).outfit_custom, '蓝色工装')
  assert.equal(tourOf(kept[0]!).notes, '生产区补充说明')
  assert.equal(tourOf(kept[0]!).camera, 'selfie')
  assert.equal(tourOf(kept[1]!).notes, '检验区补充说明')
  assert.throws(
    () =>
      applyTourPlan({
        script,
        settings: settings(),
        segments: base,
        rows: [
          { area: 'production', outfit_mode: 'custom', outfit_custom: '' },
          { area: 'inspection', movement: 'stay' },
        ],
      }),
    (error: unknown) => error instanceof JmError && error.message === '自定义服装须填写1至1000字',
  )
})

test('重新打开用的片段摘要带回补充要求，且冻结段优化不改已生成服装', () => {
  const base = planned()
  const snapshot = buildTourRouteSnapshot({
    taskId: 'jmt_synthetic',
    taskVersion: 2,
    routeVersion: 1,
    source: 'save_plan',
    settings: settings(),
    script,
    segments: base,
  })
  assert.equal(snapshot.segments[0]?.notes, '生产区补充说明')
  assert.equal(snapshot.segments[1]?.notes, '检验区补充说明')
  assert.equal(snapshot.segments[0]?.outfit_custom, '蓝色工装')

  const frozen = base.map((segment, index) =>
    index === 0 ? { ...segment, file: 'synthetic-first.mp4', status: 'complete' } : segment,
  ) as JmSegment[]
  const optimized = optimizePendingTour({
    kind: 'tour',
    script,
    speed: 4,
    spent: 0,
    settings: settings(),
    segments: frozen,
  })
  assert.deepEqual(optimized.unchangedSegments, [0, 1])
  assert.deepEqual(optimized.updatedSegments, [])
  assert.deepEqual(optimized.segments, frozen)
  assert.equal(tourOf(optimized.segments[0]!).outfit_custom, '蓝色工装')
  assert.equal(tourOf(optimized.segments[0]!).notes, '生产区补充说明')
  assert.equal(optimized.segments[0]!.file, 'synthetic-first.mp4')
})

test('服装策略变化仍重算路线，不把旧的自定义服装留在新策略上', () => {
  const base = planned()
  const revised = prepareTourSegments({
    task: { script, speed: 4, segments: base },
    previousSettings: settings(),
    nextSettings: settings({ outfit_policy: 'occasional' }),
    nextScript: script,
    nextSpeed: 4,
    segments: base.map((segment) => ({ ...segment })),
    segmentsChanged: true,
    source: 'update_task',
  })
  assert.equal(tourOf(revised[0]!).outfit_mode, 'base')
  assert.equal(tourOf(revised[0]!).outfit_custom, '')
})

test('重复台词分别保留对应路线，已带路线的第一行不会再覆盖第二行', () => {
  const [first, second] = planned()
  assert.ok(first && second)
  assert.ok(typeof first.text === 'string')
  const repeated = { ...second, text: first.text }
  const settingsNow = settings()
  const rows = prepareTourSegments({
    task: { script, speed: 4, segments: [first, repeated] },
    previousSettings: settingsNow,
    nextSettings: settingsNow,
    nextScript: script,
    nextSpeed: 4,
    segments: [first, bare(first.text, 18)],
    segmentsChanged: true,
    source: 'save_segments',
  })
  assert.equal(tourOf(rows[0]!).notes, '生产区补充说明')
  assert.equal(tourOf(rows[1]!).notes, '检验区补充说明')
})

test('缩短步行段时按显式修正的路线校验，保留未修改的服装，明确重规划仍能生成新路线', () => {
  const current = settings()
  const segments = applyTourPlan({
    script,
    settings: current,
    segments: planned(),
    rows: [
      { area: 'production', movement: 'walk', end_area: 'inspection' },
      { area: 'display', outfit_mode: 'custom', outfit_custom: '蓝色工装' },
    ],
  })
  const input = {
    task: { script, speed: 4, segments },
    previousSettings: current,
    nextSettings: current,
    nextScript: script,
    nextSpeed: 4,
    segments: [{ ...segments[0]!, duration: 10 }, segments[1]!],
    segmentsChanged: true,
  }
  const revised = prepareTourSegments({
    ...input,
    source: 'save_plan',
    plan: [
      { area: 'production', movement: 'stay', end_area: '' },
      { area: 'display', movement: 'stay' },
    ],
  })
  assert.equal(tourOf(revised[0]!).movement, 'stay')
  assert.equal(tourOf(revised[1]!).outfit_custom, '蓝色工装')
  const replanned = prepareTourSegments({ ...input, source: 'replan' })
  assert.equal(replanned.length, 2)
  assert.equal(replanned[0]?.duration, 10)
})
