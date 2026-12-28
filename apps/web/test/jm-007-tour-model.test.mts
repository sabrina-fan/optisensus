import assert from 'node:assert/strict'
import test from 'node:test'
import { proxyToBusinessApi } from '../lib/identity-proxy.ts'
import { WEB_UPLOAD_DEFAULTS } from '../lib/upload-limits.ts'
import { jsonRequest, withUpstream } from './support/route-upstream.mts'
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

test('路线列表支持历史摘要，但拒绝损坏的摘要、冒充完整当前快照及版本指纹不符', () => {
  const digest = 'a'.repeat(64)
  const snapshot = { kind: 'tour_route_summary', digest, route_plan: version.snapshot.route_plan }
  const route = { ...version, snapshot_digest: digest, snapshot }
  const data = {
    status: 'ok',
    task_id: 'jm-task-1',
    enabled: true,
    route_version: 1,
    route_versions: [route],
    operations: [{ ...operation, after_snapshot: snapshot }],
  }
  const parsed = parseTourHistoryEnvelope(data)
  assert.deepEqual(parsed?.route_versions[0]?.snapshot, snapshot)
  assert.equal(parsed?.operations[0]?.after_snapshot?.digest, digest)
  assert.equal(
    parseTourHistoryEnvelope({ ...data, route_versions: [{ ...route, snapshot_digest: 'b'.repeat(64) }] }),
    undefined,
  )
  assert.equal(
    parseTourHistoryEnvelope({
      ...data,
      operations: [{ ...operation, after_snapshot: { ...snapshot, digest: 'bad' } }],
    }),
    undefined,
  )
  assert.equal(
    parseTourReadEnvelope({ status: 'ok', task: taskFixture(), tour: { ...detail(), snapshot } }),
    undefined,
  )
})

test('长带看历史只对即梦指定路径使用提示词上限，普通接口和超限回复仍拦截', async () => {
  const root = '/api/workbench/workspaces/ws/workbenches/jm/projects/prj/jm/tasks/task'
  const request = (path: string) => proxyToBusinessApi(jsonRequest(path), 'workbench')
  let body = JSON.stringify({ text: 'x'.repeat(WEB_UPLOAD_DEFAULTS.workbenchResponseBytes) })
  await withUpstream(
    () => ({ status: 200, body }),
    async () => {
      for (const action of ['tour?history=summary', 'tour/history', 'tour/optimize', 'prompts']) {
        const response = await request(root + '/' + action)
        assert.equal(response.status, 200, action)
        assert.equal(await response.text(), body)
      }
      for (const path of [
        root + '/tour/nested',
        root + '/references',
        root.replace('/workbenches/jm/', '/workbenches/cy/') + '/tour',
      ]) {
        assert.equal((await request(path)).status, 502, path)
      }
      body = JSON.stringify({ text: 'x'.repeat(WEB_UPLOAD_DEFAULTS.narrationPromptsResponseBytes) })
      assert.equal((await request(root + '/tour')).status, 502)
    },
  )
})

test('JM 长任务详情、保存和预算保留完整分段，其他接口和过大响应仍拦截', async () => {
  const root = '/api/workbench/workspaces/ws/workbenches/jm/projects/p/jm/tasks'
  const detail = root + '/task-1'
  const segments = Array.from({ length: 60 }, (_, index) => ({ index, text: '口播'.repeat(1700) }))
  let body = JSON.stringify({ task: { segments } })
  let status = 200
  const get = (path: string) => proxyToBusinessApi(jsonRequest(path), 'workbench')
  const put = (path: string) =>
    proxyToBusinessApi(jsonRequest(path, { method: 'PUT', body: '{}' }), 'workbench')
  await withUpstream(
    () => ({ status, body }),
    async () => {
      for (const path of [detail, detail + '/budget']) {
        const response = await get(path)
        assert.equal(response.status, 200, path)
        assert.equal(await response.text(), body)
      }
      for (const path of [detail, detail + '/segments', detail + '/budget']) {
        assert.equal(await (await put(path)).text(), body, path)
      }
      for (const path of [
        root,
        root + '/trash',
        detail + '/references',
        detail + '/budget/x',
        detail.replace('/jm/', '/cy/'),
      ]) {
        assert.equal((await get(path)).status, 502, path)
      }
      status = 403
      assert.equal((await get(detail)).status, 502)
      status = 200
      body = JSON.stringify({ task: { script: 'x'.repeat(8 * 1024 * 1024) } })
      assert.equal((await get(detail)).status, 502)
    },
  )
})

test('JM-006 288 段提示词只扩大成功 GET/PUT，错误、带看、请求体及其他路径仍有界', async () => {
  const root = '/api/workbench/workspaces/ws/workbenches/jm/projects/p/jm/tasks/task-1'
  const path = root + '/prompts'
  const request = (url: string, method = 'GET', body = '{}') =>
    proxyToBusinessApi(jsonRequest(url, method === 'GET' ? {} : { method, body }), 'workbench')
  const segments = Array.from({ length: 288 }, (_, index) => ({ index, prompt: '合'.repeat(3500) }))
  let body = JSON.stringify({
    task: { segments },
    segments: segments.map((s) => ({ ...s, auto_prompt: s.prompt })),
  })
  let status = 200
  let calls = 0
  await withUpstream(
    () => {
      calls++
      return { status, body }
    },
    async () => {
      for (const method of ['GET', 'PUT']) {
        const result = await request(path, method)
        assert.equal(result.status, 200)
        assert.equal(await result.text(), body)
      }
      assert.equal(calls, 2)
      assert.equal(
        (
          await request(
            path,
            'PUT',
            JSON.stringify({ text: 'x'.repeat(WEB_UPLOAD_DEFAULTS.workbenchRequestBytes) }),
          )
        ).status,
        413,
      )
      assert.equal(calls, 2)
      for (const url of [
        root + '/tour',
        path + '/nested',
        path.replace('/jm/', '/cy/'),
        path.replace('task-1', 'trash'),
      ])
        assert.equal((await request(url)).status, 502)
      assert.equal((await request(path, 'POST')).status, 502)
      status = 403
      assert.equal((await request(path)).status, 502)
      status = 200
      body = JSON.stringify({ text: 'x'.repeat(24 * 1024 * 1024) })
      assert.equal((await request(path)).status, 502)
    },
  )
})

test('JM-006 显式提示词上限优先，工作台响应配置不乘倍数', async () => {
  const path = '/api/workbench/workspaces/ws/workbenches/jm/projects/p/jm/tasks/task-1/prompts'
  const request = () => proxyToBusinessApi(jsonRequest(path), 'workbench')
  const body = JSON.stringify({ text: 'x'.repeat(1024) })
  const name = 'OPTISENSUS_WEB_NARRATION_PROMPTS_RESPONSE_BYTES'
  const generic = 'OPTISENSUS_WEB_WORKBENCH_RESPONSE_BYTES'
  const previous = { [name]: process.env[name], [generic]: process.env[generic] }
  try {
    process.env[generic] = '1024'
    delete process.env[name]
    await withUpstream(
      () => ({ body, status: 200 }),
      async () => {
        assert.equal((await request()).status, 502)
        process.env[name] = '2048'
        assert.equal((await request()).status, 200)
        process.env[name] = '512'
        assert.equal((await request()).status, 502)
      },
    )
  } finally {
    for (const key of [name, generic] as const) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
})

test('JM 仅给实际分段提示词计额，普通信封多一个字节仍拦截', async () => {
  const path = '/api/workbench/workspaces/ws/workbenches/jm/projects/p/jm/tasks/task-1'
  const request = (url: string) => proxyToBusinessApi(jsonRequest(url), 'workbench')
  let body = ''
  await withUpstream(
    () => ({ status: 200, body }),
    async () => {
      for (const prompts of [false, true]) {
        const url = prompts ? path + '/prompts' : path
        const size = (prompts ? 24 : 8) * 1024 * 1024
        const segment = { prompt: '尾'.repeat(14500) }
        const payload = {
          task: { segments: [segment] },
          ...(prompts ? { segments: [{ ...segment, auto_prompt: segment.prompt }] } : {}),
          note: '',
        }
        const extra = Buffer.byteLength(segment.prompt) * (prompts ? 3 : 1)
        payload.note = 'x'.repeat(size + extra - Buffer.byteLength(JSON.stringify(payload)))
        body = JSON.stringify(payload)
        assert.equal((await request(url)).status, 200)
        payload.note += 'x'
        body = JSON.stringify(payload)
        assert.equal((await request(url)).status, 502)
      }
    },
  )
})
