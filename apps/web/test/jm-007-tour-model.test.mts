import assert from 'node:assert/strict'
import test from 'node:test'
import { parseTaskValue } from '../lib/narration-parse.ts'
import { parseTourCatalogEnvelope } from '../lib/narration-tour-catalog-parse.ts'
import {
  parseTourHistoryEnvelope,
  parseTourReadEnvelope,
  parseTourWriteEnvelope,
} from '../lib/narration-tour-detail-parse.ts'
import {
  DEFAULT_TOUR_SETTINGS,
  fallbackTourSettings,
  parseTourSettings,
  parseTourTaskSummary,
} from '../lib/narration-tour-types.ts'
import {
  catalog,
  detail,
  operation,
  pacing,
  settings,
  taskFixture,
  version,
} from './support/jm-007-tour-model-fixtures.mts'

test('parseTourSettings 校验枚举、必填文本与布尔值并支持默认回退', () => {
  assert.deepEqual(parseTourSettings(settings), settings)
  assert.deepEqual(fallbackTourSettings(), DEFAULT_TOUR_SETTINGS)
  assert.equal(parseTourSettings({ ...settings, camera: 'drone' }), undefined)
  assert.equal(parseTourSettings({ ...settings, route: 'manual' }), undefined)
  assert.equal(parseTourSettings({ ...settings, outfit_policy: 'custom' }), undefined)
  assert.equal(parseTourSettings({ ...settings, rhythm: 'medium' }), undefined)
  assert.equal(parseTourSettings({ ...settings, shot_pacing: 'fast' }), undefined)
  assert.equal(parseTourSettings({ ...settings, theme: '' }), undefined)
  assert.equal(parseTourSettings({ ...settings, style: '' }), undefined)
  assert.equal(parseTourSettings({ ...settings, product: '' }), undefined)
  assert.equal(parseTourSettings({ ...settings, product_details: 'a'.repeat(1001) }), undefined)
  assert.equal(parseTourSettings({ ...settings, notes: 'a'.repeat(1001) }), undefined)
  assert.equal(parseTourSettings({ ...settings, extras: 'yes' }), undefined)
  assert.equal(parseTourSettings(null), undefined)
  assert.equal(parseTourSettings([]), undefined)
})

test('parseTourTaskSummary 解析带看摘要并在异常时回退', () => {
  const parsed = parseTourTaskSummary(
    { enabled: true, locked: true, segment_count: 3, frozen_segments: [0], pending_segments: [1, 2] },
    3,
  )
  assert.deepEqual(parsed, {
    enabled: true,
    locked: true,
    segment_count: 3,
    frozen_segments: [0],
    pending_segments: [1, 2],
  })
  const fallback = parseTourTaskSummary({ enabled: true, frozen_segments: [-1] }, 2)
  assert.deepEqual(fallback, {
    enabled: false,
    locked: false,
    segment_count: 2,
    frozen_segments: [],
    pending_segments: [],
  })
  assert.equal(parseTourTaskSummary(null, 4).segment_count, 4)
})

test('parseTourCatalogEnvelope 解析主题、风格、区域与默认带看配置', () => {
  const parsed = parseTourCatalogEnvelope({ status: 'ok', catalog })
  assert.ok(parsed)
  assert.equal(parsed.themes.factory!.title, '产品工厂')
  assert.equal(parsed.themes.factory!.styles.length, 2)
  assert.deepEqual(parsed.themes.factory!.areas[0]!.outfits, ['base', 'custom'])
  assert.equal(parsed.products.bed, '宠物床')
  assert.deepEqual(parsed.defaults, DEFAULT_TOUR_SETTINGS)
  assert.equal(parseTourCatalogEnvelope({ status: 'error', catalog }), undefined)
  const missingRoutes = structuredClone(catalog)
  delete (missingRoutes.themes.factory!.areas[0] as unknown as Record<string, unknown>).routes
  assert.equal(parseTourCatalogEnvelope({ status: 'ok', catalog: missingRoutes }), undefined)
  const emptyStyles = structuredClone(catalog)
  emptyStyles.themes.factory!.styles = []
  assert.equal(parseTourCatalogEnvelope({ status: 'ok', catalog: emptyStyles }), undefined)
  assert.equal(parseTourCatalogEnvelope({ status: 'ok', catalog: { ...catalog, themes: {} } }), undefined)
})

test('parseTaskValue 解析带看任务类型、配置与摘要', () => {
  const task = parseTaskValue(taskFixture())
  assert.ok(task)
  assert.equal(task.kind, 'tour')
  assert.deepEqual(task.tour_settings, settings)
  assert.equal(task.tour.enabled, true)
  assert.deepEqual(task.tour.pending_segments, [0])
  assert.equal(parseTaskValue({ ...taskFixture(), tour_settings: { theme: '' } }), undefined)
  const legacy = parseTaskValue({ ...taskFixture(), tour_settings: undefined, tour: undefined })
  assert.ok(legacy)
  assert.equal(legacy.tour_settings, null)
  assert.equal(legacy.tour.segment_count, 0)
  assert.equal(legacy.tour.enabled, false)
})

test('带看详情/写入/历史响应解析校验结构并拒绝缺失字段', () => {
  const read = parseTourReadEnvelope({ status: 'ok', task: taskFixture(), tour: detail() })
  assert.ok(read)
  assert.equal(read.task.kind, 'tour')
  assert.equal(read.tour.route_version, 1)
  assert.equal(read.tour.segments[0]!.route, '从生产区走向检验区')
  assert.equal(
    parseTourReadEnvelope({ status: 'ok', task: taskFixture(), tour: { ...detail(), segments: undefined } }),
    undefined,
  )
  const write = parseTourWriteEnvelope({
    status: 'ok',
    task: taskFixture(),
    tour: detail(),
    updated_segments: [0],
    unchanged_segments: [],
    pacing,
  })
  assert.ok(write)
  assert.deepEqual(write.updatedSegments, [0])
  assert.deepEqual(write.pacing, pacing)
  assert.equal(
    parseTourWriteEnvelope({
      status: 'ok',
      task: taskFixture(),
      tour: detail(),
      updated_segments: [-1],
      unchanged_segments: [],
    }),
    undefined,
  )
  const history = parseTourHistoryEnvelope({
    status: 'ok',
    task_id: 'jm-task-1',
    enabled: true,
    route_version: 1,
    route_versions: [version],
    operations: [operation],
  })
  assert.ok(history)
  assert.equal(history.operations[0]!.sequence, 1)
  assert.equal(history.route_versions[0]!.snapshot!.digest, 'digest-v1')
  assert.equal(
    parseTourHistoryEnvelope({
      status: 'ok',
      task_id: 'jm-task-1',
      enabled: true,
      route_version: 1,
      route_versions: [version],
      operations: [{ ...operation, after_snapshot: null }],
    }),
    undefined,
  )
  assert.equal(parseTourHistoryEnvelope({ status: 'ok', route_version: 1 }), undefined)
})
