import { execFileSync } from 'node:child_process'
import { globSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { bundleEntries, readInventory } from './business-api.mts'
import { checkRequests } from './business-api-coverage-requests.mts'
import { domains, root, source } from './business-api-test-fixtures.mts'

type TraceItem = {
  client: string
  path: string
  method: string
  value?: string
  bytes?: number
  rejectedBeforeFetch?: string[]
}

type InventoryData = { factories: Record<string, string[]>; trace: TraceItem[] }

function inspectInventory(): InventoryData {
  const script =
    "import {inspectInventory} from './tools/dev/business-api.mts'; const {factories,trace}=await inspectInventory(); console.log(JSON.stringify({factories,trace}))"
  const data = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    timeout: 45000,
    encoding: 'utf8',
  })
  return JSON.parse(data) as InventoryData
}

function expectFactoryCreation({ factories, trace }: InventoryData) {
  const create = 'shared.projectIntent.createProjectIntent'
  const delivery = 'shared.delivery.createDeliveryDownloads'
  expect(factories[create]).toEqual(expect.arrayContaining(['submit', 'reset']))
  expect(factories[delivery]).toEqual(
    expect.arrayContaining(['downloadItem', 'downloadManifest', 'clearGrants']),
  )
  expect(
    trace.filter((r) => r.client === create + '.submit' && r.method === 'POST').map((r) => r.value),
  ).toEqual(['previous', 'updated'])
}

function expectNarrationTrace(trace: TraceItem[]) {
  for (const name of ['fetchVideoModels', 'fetchVideoCreationModels'])
    expect(trace.filter((r) => r.client === 'ic.video.' + name).map((r) => r.path)).toEqual([
      '/api/workbench/workspaces/w/workbenches/ic/models/capabilities?generation=video',
    ])
  const checks = trace.filter((r) => r.client === 'jm.narration.openNarrationSession.check')
  expect(checks).toHaveLength(14)
  expect(checks.at(-1)).toMatchObject({
    method: 'GET',
    path: '/api/workbench',
    rejectedBeforeFetch: ['旧账号列表', '旧账号新建'],
  })
  expect(
    trace
      .filter((r) => r.client === 'jm.narration.createNarrationApi.load')
      .map((r) => r.path)
      .sort(),
  ).toEqual([
    '/api/workbench/workspaces/w/workbenches/jm/jm/library',
    '/api/workbench/workspaces/w/workbenches/jm/jm/models',
    '/api/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks',
  ])
}

function expectArtifactTrace(trace: TraceItem[]) {
  expect(trace.filter((r) => r.client === 'ic.remakePlan.getRemakePlan')).toEqual([
    {
      client: 'ic.remakePlan.getRemakePlan',
      method: 'GET',
      path: '/api/workbench/workspaces/w/workbenches/ic/projects/p/remake-plans/plan',
      value: 'runs[].playback.url',
    },
  ])
  expect(trace.filter((r) => r.client === 'ic.canvasPng.verifyOriginal')).toEqual([
    {
      client: 'ic.canvasPng.verifyOriginal',
      method: 'GET',
      path: '/api/ic/canvas/w/canvases/canvas/media/preview?version=1&nodeId=node',
      bytes: 12,
      rejectedBeforeFetch: ['画布版本', '节点地址', '工作空间', '素材版本', '节点类型', '画布状态'],
    },
  ])
  expect(trace.filter((r) => r.client === 'ic.canvasMedia.downloadEntry')).toEqual([
    expect.objectContaining({
      method: 'GET',
      path: '/api/ic/canvas/w/canvases/canvas/media/preview?version=1&nodeId=node',
      bytes: 5,
    }),
  ])
}

function expectUploadTrace(trace: TraceItem[]) {
  const uploads = trace.filter((r) => r.client === 'jm.references.createReferenceUploadAction')
  expect(uploads.filter((r) => r.method === 'PUT').map((r) => r.path)).toEqual([
    '{grantUrl}?partNumber=1',
    '{grantUrl}',
  ])
  expect(uploads.filter((r) => r.path.endsWith('/complete')).map((r) => r.value)).toEqual(['11', '11'])
}

function expectDeliveryTrace(trace: TraceItem[]) {
  const delivery = 'shared.delivery.createDeliveryDownloads'
  const base = '/api/workbench/workspaces/w/workbenches/cy/projects/p/deliveries/archive'
  const issue = base + '/items/item/download-grants'
  expect(trace.filter((r) => r.client.startsWith(delivery + '.')).map((r) => [r.method, r.path])).toEqual([
    ['POST', issue],
    ['GET', '{grantUrl}'],
    ['POST', issue + '/first/renew'],
    ['GET', '{grantUrl}'],
    ['GET', base + '/manifest'],
  ])
}

test('按实际请求区分本地媒体、夹具和服务端，同文件追加请求仍阻断', () => {
  for (const path of [
    'apps/web/app/ic-001/canvas/BoardMedia.tsx',
    'apps/web/app/ic-013/hypit-lab/fixture-probe.ts',
    'apps/web/app/change-password/page.tsx',
    'apps/web/lib/ic/media/browser-media.ts',
    'apps/web/lib/ic/director/model-loader.ts',
    'apps/web/lib/ic/director/model-scene.ts',
  ]) {
    expect(checkRequests(path, source(path))).toHaveLength(1)
    expect(() => checkRequests(path, source(path) + "\nfetch('/api/new')")).toThrow(/new/u)
  }
})

test('新页面直连会失败，字符串和注释中的请求不误报', () => {
  const page = 'apps/web/app/new/page.tsx'
  expect(checkRequests(page, "const sample = 'fetch(1)' // fetch(2)")).toEqual([])
  for (const call of [
    'fetch(url)',
    'window.fetch(url)',
    'globalThis.fetch?.(url)',
    'new XMLHttpRequest()',
    'new EventSource(url)',
    'new WebSocket(url)',
    'const send = window.fetch; send(url)',
  ]) {
    expect(() => checkRequests(page, call)).toThrow(/page.tsx/u)
  }
})

test('按需构建独立辅助包，保留三个工作台与公共入口', () => {
  expect(Object.keys(bundleEntries(() => false))).toEqual(domains)
  expect(bundleEntries(() => true)).toMatchObject({
    contract: root + '/contract.ts',
    host: root + '/host.ts',
  })
})

test('独立构造实际共享工厂并回放创建、授权、续签、文件和清单下载', () => {
  const data = inspectInventory()
  expectFactoryCreation(data)
  expectNarrationTrace(data.trace)
  expectArtifactTrace(data.trace)
  expectUploadTrace(data.trace)
  expectDeliveryTrace(data.trace)
}, 50000)

test('四域清单与实际浏览器分包、页面和测试一致', () => {
  execFileSync(process.execPath, ['tools/dev/business-api.mts'], { timeout: 55000 })
  const { requests } = JSON.parse(source('.cache/business-api/coverage.json')) as { requests: unknown[] }
  expect(requests).toContainEqual(
    expect.objectContaining({
      path: 'apps/web/app/change-password/page.tsx',
      kind: 'server',
    }),
  )
}, 60000)

test('每个功能编号都有唯一的 API 清单，已移除的入口不再登记', () => {
  const ids = Array.from(
    source('docs/Optisensus.md').matchAll(/^\| ((?:IC|JM|CY|SH|PL)-\d+) \|/gmu),
    (match) => match[1] ?? '',
  )
  const actual = domains.flatMap((domain) => {
    const inventory = readInventory(domain)
    for (const [id, names] of Object.entries(inventory)) {
      expect(['CY-017', 'CY-018', 'CY-019', 'CY-020']).not.toContain(id)
      expect(new Set(names).size, id).toBe(names.length)
    }
    return Object.keys(inventory)
  })
  expect(actual.sort()).toEqual(ids.sort())
})

test('浏览器业务入口覆盖三个工作台与公共客户端', () => {
  const modules = domains.flatMap((domain) =>
    Array.from(source(root + '/' + domain + '.ts').matchAll(/from ['"]([^'"]+)['"]/gu), (match) =>
      resolve(root, match[1] ?? ''),
    ),
  )
  const clients = globSync('apps/web/{lib,app}/**/*-client.ts')
  const serverActionHelper = 'apps/web/app/admin/roles/workflow-budget-client.ts'
  const missing = clients.filter((path) => {
    if (path === serverActionHelper || modules.includes(resolve(path))) return false
    const lines = source(path).trim().split('\n').filter(Boolean)
    return !lines.every((line) => {
      if (line.startsWith('export type ')) return true
      const target = /^export (?:\*|\{[^}]+\}) from '([^']+)'$/u.exec(line)?.[1]
      return target && modules.includes(resolve(dirname(path), target))
    })
  })
  expect(missing).toEqual([])
})
