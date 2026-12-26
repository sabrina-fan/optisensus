import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareTourCreate, prepareTourSegments } from '../src/jm/tour-task.ops.ts'
import { buildTourRouteSnapshot, snapshotDigest } from '../src/jm/tour/summary.ts'
import { optimizePendingTour } from '../src/jm/tour/optimize.ts'
import { readTourData } from '../src/jm/tour/segment-model.ts'

function prompt(value: unknown) {
  assert.ok(typeof value === 'string')
  return value
}
const script = '今天慢慢聊。'
function create(taskId: string, roundKey = '') {
  return prepareTourCreate({
    kind: 'tour',
    taskId,
    roundKey,
    wardrobe: '蓝衣',
    script,
    speed: 4,
    tourSettingsRaw: { theme: 'yacht', route: 'theme', outfit_policy: 'occasional' },
    segments: [{ index: 1, text: script, duration: 10 }],
  })
}
// tour.py:126–140, tour_itinerary.py:58–72，六个区域独立按原版摘要排序。
test('首轮使用任务 ID，换轮拼接轮次键，偶尔换装只在命中轮次启用', () => {
  for (const [id, key, seed, area, outfit] of [
    ['fixture-0', '', 465349929, 'marina', 'base'],
    ['fixture-1', '', 69768924, 'dining', 'elegant'],
    ['fixture-0', 'r2', 2654061642, 'bow', 'base'],
  ] as const) {
    const { segments } = create(id, key)
    const row = readTourData(segments[0]!)!
    assert.deepEqual([row.area, row.seed, row.outfit_mode], [area, seed, outfit])
    if (outfit === 'base') assert.match(prompt(segments[0]!.prompt), /本段唯一服装：蓝衣。/u)
    assert.deepEqual(create(id, key).segments, segments)
  }
})
test('保存手选区域后连续优化保持手改，改变主题重选景，旧轮设置与摘要独立', () => {
  const { segments, tourSettings } = create('fixture-0')
  const settings = tourSettings!
  const task = { id: 'fixture-0', roundKey: '', wardrobe: '蓝衣', script, speed: 4, segments }
  const input = {
    task,
    segments,
    previousSettings: settings,
    nextSettings: settings,
    nextScript: script,
    nextSpeed: 4,
    segmentsChanged: false,
    source: 'save_plan' as const,
  }
  const manual = prepareTourSegments({ ...input, plan: [{ area: 'upper', notes: '保留' }] })
  const override = '  手改\n🧵  '
  const args = {
    kind: 'tour',
    settings,
    speed: 4,
    script,
    spent: 0,
    segments: [{ ...manual[0]!, prompt_override: override }],
  }
  const first = optimizePendingTour(args)
  const again = optimizePendingTour({ ...args, segments: first.segments })
  assert.deepEqual(again.updatedSegments, [])
  assert.deepEqual(again.segments, first.segments)
  assert.equal(again.segments[0]!.prompt, override)
  assert.equal(readTourData(again.segments[0]!)!.area, 'upper')
  const snapshot = buildTourRouteSnapshot({
    taskId: task.id,
    taskVersion: 2,
    routeVersion: 2,
    source: 'save_plan',
    script,
    settings,
    segments: again.segments,
  })
  const next = prepareTourSegments({
    ...input,
    segments: manual,
    nextSettings: { ...settings, theme: 'villa' },
  })
  assert.equal(readTourData(next[0]!)!.theme, 'villa')
  settings.notes = '下一轮'
  assert.equal(snapshot.settings.notes, '')
  assert.equal(snapshot.segments[0]!.prompt, override)
  assert.equal(snapshot.digest, snapshotDigest(snapshot))
})

test('重开沿用已有分镜，按新轮次和服装刷新，原轮内容保持不变', () => {
  const { segments, tourSettings } = create('fixture-0')
  const before = structuredClone(segments)
  const task = { id: 'fixture-0', roundKey: 'r2', wardrobe: '红衣', script, speed: 4, segments }
  const next = prepareTourSegments({
    task,
    segments,
    previousSettings: tourSettings!,
    nextSettings: tourSettings!,
    nextScript: script,
    nextSpeed: 4,
    segmentsChanged: false,
    source: 'update_task',
  })
  const row = readTourData(next[0]!)!
  assert.deepEqual([row.area, row.seed, row.wardrobe], ['marina', 2654061642, '红衣'])
  assert.match(prompt(next[0]!.prompt), /本段唯一服装：红衣。/u)
  assert.match(prompt(next[0]!.prompt), /晴天早晨的清透柔和光线/u)
  assert.deepEqual(segments, before)
})
