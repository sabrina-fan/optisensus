import assert from 'node:assert/strict'
import type { JmTaskView } from './jm-http-types.mts'
import { jmSend, jmTaskPath, taskOf } from './jm-http-flow.mts'
import { taskSettings, toursOf } from './jm-007-tour-http-assert.mts'
import {
  TOUR_SCRIPT,
  TOUR_SEGMENTS,
  createTourTask,
  getTourTask,
  readCatalog,
  readHistory,
  readTour,
  saveTour,
  snapshotOf,
  snapshotSegments,
  tourDetailOf,
  tourRows,
  type TourBase,
} from './jm-007-tour-http-flow.mts'

export { tourAllGeneratedScenario, tourOptimizePendingScenario } from './jm-007-tour-http-optimize.mts'

async function assertCatalog(base: TourBase): Promise<void> {
  const catalogResponse = await readCatalog(base)
  assert.equal(catalogResponse.status, 200, catalogResponse.text)
  const catalog = (catalogResponse.body as Record<string, unknown>).catalog as {
    themes: Record<string, { title: string; areas: Record<string, unknown>[] }>
    defaults: { theme: string }
    products: Record<string, string>
  }
  assert.equal(catalog.themes.factory!.title, '产品工厂')
  assert.equal(catalog.defaults.theme, 'factory')
  const living = catalog.themes.villa!.areas.find((area) => area.id === 'living')
  assert.ok(living)
  assert.ok(typeof living.sound === 'string' && living.sound.length > 0)
  assert.ok(Array.isArray(living.routes) && living.routes.length > 0)
  assert.ok(Array.isArray(living.outfits) && living.outfits.includes('base'))
  assert.equal(catalog.products.auto, '按文案判断')
}

function assertCreatedTour(created: JmTaskView): void {
  assert.equal(created.kind, 'tour')
  assert.equal(created.version, 1)
  assert.equal(taskSettings(created).theme, 'factory')
  assert.equal(taskSettings(created).shot_pacing, 'continuous')
  assert.equal(created.segments.length, 3)
  assert.equal(toursOf(created).enabled, true)
  assert.equal(toursOf(created).locked, false)
  assert.deepEqual(toursOf(created).pending_segments, [0, 1, 2])
  assert.deepEqual(toursOf(created).frozen_segments, [])
  for (const segment of created.segments) {
    const data = segment.tour as Record<string, unknown>
    assert.equal(data.theme, 'factory')
    assert.ok(typeof data.area === 'string' && data.area.length > 0)
    assert.ok(typeof data.action === 'string' && data.action.length > 0)
    assert.ok(Array.isArray(data.shots) && data.shots.length >= 1)
    assert.match(String(segment.prompt), /整组场景风格：/u)
    assert.match(String(segment.prompt), /环境声/u)
  }
}

function assertInitialHead(detail: Record<string, unknown>): Record<string, unknown> {
  assert.equal(detail.route_version, 1)
  assert.equal(detail.locked, false)
  assert.equal((detail.settings as Record<string, unknown>).shot_pacing, 'continuous')
  const snapshot = snapshotOf(detail)
  assert.equal(snapshot.kind, 'tour_route')
  assert.equal(snapshot.route_version, 1)
  assert.equal(String(snapshot.digest).length, 64)
  return snapshot
}

function assertInitialSummaries(detail: Record<string, unknown>, snapshot: Record<string, unknown>) {
  const summaries = snapshotSegments(detail)
  assert.equal(summaries.length, 3)
  assert.equal(summaries[0]!.text, TOUR_SEGMENTS[0]?.text)
  assert.equal(summaries[0]!.duration, 24)
  assert.equal(summaries[0]!.frozen, false)
  assert.equal(summaries[0]!.has_file, false)
  assert.ok(String(summaries[0]!.route).length > 0)
  assert.ok(String(summaries[0]!.sound).length > 0)
  const routePlan = snapshot.route_plan as Record<string, unknown>
  assert.equal(routePlan.segment_count, 3)
  assert.equal(routePlan.total_duration, 66)
  assert.ok(Array.isArray(routePlan.stops) && routePlan.stops.length >= 1)
  return summaries
}

function assertInitialHistory(detail: Record<string, unknown>): void {
  const versions = detail.route_versions as Record<string, unknown>[]
  assert.equal(versions.length, 1)
  assert.equal(versions[0]!.source, 'initial')
  assert.equal(versions[0]!.route_version, 1)
  const ops = detail.operations as Record<string, unknown>[]
  assert.equal(ops.length, 1)
  assert.equal(ops[0]!.kind, 'initial')
  assert.deepEqual(ops[0]!.updated_segments, [0, 1, 2])
  assert.deepEqual(ops[0]!.unchanged_segments, [])
}

function assertInitialSnapshot(detail: Record<string, unknown>): Record<string, unknown>[] {
  const summaries = assertInitialSummaries(detail, assertInitialHead(detail))
  assertInitialHistory(detail)
  return summaries
}

async function reviseTourSettings(base: TourBase, created: JmTaskView): Promise<void> {
  const revised = taskOf(
    await jmSend(base.ctx, base.group, 'PUT', `${jmTaskPath(base.group, base.project.id)}/${created.id}`, {
      name: '合成场景带看任务（修订）',
      script: TOUR_SCRIPT,
      scene: '合成带看场景',
      speed: 4,
      budget: 320,
      expectedVersion: 1,
      tour_settings: { camera: 'selfie' },
    }),
    200,
  )
  assert.equal(revised.version, 2)
  assert.equal(taskSettings(revised).camera, 'selfie')
  assert.equal((revised.segments[0]!.tour as Record<string, unknown>).camera, 'selfie')
  const revisedDetail = tourDetailOf(await readTour(base, created.id))
  assert.equal(revisedDetail.route_version, 2)
  const op = (revisedDetail.operations as Record<string, unknown>[])[0]!
  assert.equal(op.kind, 'update_task')
  assert.equal(op.before_route_version, 1)
  assert.equal(op.after_route_version, 2)
}

function assertSavedTask(savedBody: Record<string, unknown>, savedTask: JmTaskView): void {
  assert.equal(savedTask.version, 3)
  assert.equal(taskSettings(savedTask).style, 'urban')
  assert.equal(taskSettings(savedTask).camera, 'selfie')
  assert.equal(taskSettings(savedTask).extras, false)
  assert.equal(taskSettings(savedTask).notes, '合成拍摄要求')
  assert.deepEqual(savedBody.updated_segments, [0, 1, 2])
  assert.deepEqual(savedBody.unchanged_segments, [])
}

function assertSavedSummaries(savedDetail: Record<string, unknown>): Record<string, unknown>[] {
  const savedSummaries = snapshotSegments(savedDetail)
  assert.deepEqual(
    savedSummaries.map((summary) => summary.area),
    ['production', 'inspection', 'packing'],
  )
  assert.ok(savedSummaries.every((summary) => summary.style === 'urban'))
  assert.ok(savedSummaries.every((summary) => String(summary.prompt).includes('整组场景风格：')))
  assert.equal(String(snapshotOf(savedDetail).digest).length, 64)
  return savedSummaries
}

function assertSavedVersions(
  savedDetail: Record<string, unknown>,
  initialSummaries: Record<string, unknown>[],
): void {
  const savedVersions = savedDetail.route_versions as Record<string, unknown>[]
  assert.equal(savedVersions.length, 3)
  assert.equal(savedVersions[0]!.route_version, 3)
  assert.equal(savedVersions[0]!.source, 'save_plan')
  const originalVersion = savedVersions.find((version) => version.route_version === 1)
  assert.ok(originalVersion)
  const originalSummaries = snapshotSegments({ snapshot: originalVersion.snapshot })
  assert.deepEqual(
    originalSummaries.map((summary) => summary.area),
    initialSummaries.map((summary) => summary.area),
  )
  assert.equal(originalSummaries[0]!.prompt, initialSummaries[0]!.prompt)
  const savedOps = savedDetail.operations as Record<string, unknown>[]
  assert.equal(savedOps.length, 3)
  assert.equal(savedOps[0]!.kind, 'save_plan')
  assert.equal(savedOps[0]!.before_route_version, 2)
  assert.equal(savedOps[0]!.after_route_version, 3)
  assert.deepEqual(savedOps[0]!.updated_segments, [0, 1, 2])
  assert.equal(savedOps[1]!.kind, 'update_task')
  assert.equal(savedOps[2]!.kind, 'initial')
}

async function savePlannedTour(
  base: TourBase,
  created: JmTaskView,
  initialSummaries: Record<string, unknown>[],
): Promise<{ detail: Record<string, unknown>; summaries: Record<string, unknown>[] }> {
  const savedResponse = await saveTour(base, created.id, {
    expectedVersion: 2,
    tour_settings: { style: 'urban', extras: false, notes: '合成拍摄要求' },
    plan: tourRows(),
  })
  assert.equal(savedResponse.status, 200, savedResponse.text)
  const savedBody = savedResponse.body as Record<string, unknown>
  assertSavedTask(savedBody, savedBody.task as JmTaskView)
  const savedDetail = savedBody.tour as Record<string, unknown>
  assert.equal(savedDetail.route_version, 3)
  const savedSummaries = assertSavedSummaries(savedDetail)
  assertSavedVersions(savedDetail, initialSummaries)
  return { detail: savedDetail, summaries: savedSummaries }
}

async function assertRepeatHistory(
  base: TourBase,
  created: JmTaskView,
  repeatDetail: Record<string, unknown>,
  repeatTask: JmTaskView,
  savedSummaries: Record<string, unknown>[],
): Promise<void> {
  assert.deepEqual(
    snapshotSegments(repeatDetail).map((summary) => summary.route),
    savedSummaries.map((summary) => summary.route),
  )
  const historyResponse = await readHistory(base, created.id)
  assert.equal(historyResponse.status, 200, historyResponse.text)
  const history = historyResponse.body as Record<string, unknown>
  assert.equal(history.route_version, 4)
  const versions = history.route_versions as Record<string, unknown>[]
  assert.equal(versions.length, 4)
  assert.equal(versions[0]!.route_version, 4)
  const ops = history.operations as Record<string, unknown>[]
  assert.equal(ops.length, 4)
  assert.equal(ops[0]!.kind, 'save_plan')
  assert.deepEqual(ops[0]!.updated_segments, [])
  assert.deepEqual(ops[0]!.unchanged_segments, [0, 1, 2])
  assert.deepEqual(ops[0]!.after_snapshot, snapshotOf(repeatDetail))
  const reopened = tourDetailOf(await readTour(base, created.id))
  assert.equal(reopened.route_version, 4)
  assert.deepEqual(snapshotSegments(reopened), snapshotSegments(repeatDetail))
  const reopenedTask = await getTourTask(base, created.id)
  assert.equal(reopenedTask.version, 4)
  assert.deepEqual(reopenedTask.segments, repeatTask.segments)
}

async function repeatSaveAndCheckHistory(
  base: TourBase,
  created: JmTaskView,
  savedSummaries: Record<string, unknown>[],
): Promise<void> {
  const repeatResponse = await saveTour(base, created.id, { expectedVersion: 3, plan: tourRows() })
  assert.equal(repeatResponse.status, 200, repeatResponse.text)
  const repeatBody = repeatResponse.body as Record<string, unknown>
  const repeatTask = repeatBody.task as JmTaskView
  assert.equal(repeatTask.version, 4)
  assert.deepEqual(repeatBody.updated_segments, [])
  assert.deepEqual(repeatBody.unchanged_segments, [0, 1, 2])
  const repeatDetail = repeatBody.tour as Record<string, unknown>
  assert.equal(repeatDetail.route_version, 4)
  await assertRepeatHistory(base, created, repeatDetail, repeatTask, savedSummaries)
}

export async function tourCatalogHistoryScenario(base: TourBase): Promise<void> {
  await assertCatalog(base)
  const created = await createTourTask(base)
  assertCreatedTour(created)
  const initialSummaries = assertInitialSnapshot(tourDetailOf(await readTour(base, created.id)))
  await reviseTourSettings(base, created)
  const saved = await savePlannedTour(base, created, initialSummaries)
  await repeatSaveAndCheckHistory(base, created, saved.summaries)
}
