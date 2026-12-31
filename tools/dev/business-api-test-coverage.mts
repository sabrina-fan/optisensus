import { expect, test } from 'vitest'
import { validateCoverage } from './business-api.mts'
import { auditClients } from './business-api-clients.mts'
import { compareRequests } from './business-api-probes.mts'
import { operation, root } from './business-api-test-fixtures.mts'

function coverage(rows: unknown) {
  return validateCoverage(
    { ic: rows },
    [{ id: 'IC-007', groups: ['ic.image'] }],
    {
      'ic.image': ['fetchImageProjects'],
    },
    {},
  )
}

test('同一客户端的不同端点分别输出，缺测试证据进入缺口', () => {
  const rows = [operation, { ...operation, path: operation.path + '/{projectId}' }]
  const report = coverage(rows)
  expect(report.operations).toEqual(rows)
  expect(report.gaps).toEqual(rows)
})

test('有入口和测试的操作保留原字段，本地、服务端和缺口可省去接口值', () => {
  const evidence = { ...operation, test: 'apps/web/test/ic-007-image.spec.mts' }
  const local = { ...evidence, kind: 'local', client: '', method: '', path: '', operation: '选择工程' }
  const server = { ...local, kind: 'server', operation: '校验工程权限' }
  const gap = { ...local, kind: 'gap', operation: '等待接入', entry: '' }
  const rows = [evidence, local, server, gap]
  expect(coverage(rows)).toEqual({ operations: rows, gaps: [gap] })
})

test.each(
  [
    [],
    [operation, operation],
    [{ ...operation, features: ['IC-999'] }],
    [{ ...operation, features: ['IC-007', 'IC-007'] }],
    [{ ...operation, operation: '' }],
    [{ ...operation, client: 'ic.image.typo' }],
    [{ ...operation, method: 'get' }],
    [{ ...operation, path: '/api/{broken' }],
    [{ ...operation, path: '/api/workbenches/cy/projects' }],
    [{ ...operation, reason: ' ' }],
    [{ ...operation, test: operation.entry }],
    [{ ...operation, test: 'apps/web/test/missing.test.mts' }],
    [{ ...operation, entry: 'apps/web/app/../lib/image-creation-client.ts' }],
    [{ ...operation, kind: 'unknown' }],
    [{ ...operation, entry: null }],
    [{ ...operation, client: '', path: '', method: '' }],
    [{ ...operation, test: 'apps/web/test/cy-013-manuscript-parity-browser.test.mts', reason: undefined }],
    [{ ...operation, kind: 'pending' }],
  ].map((rows) => ({ rows })),
)('拒绝空洞、重复、越界或无效清单 $rows', ({ rows }) => {
  expect(() => coverage(rows)).toThrow(Error)
})

test('每个编号都要有操作，待定和缺口不得冒充接口', () => {
  const gap = {
    ...operation,
    features: ['CY-015'],
    kind: 'gap',
    entry: '',
    client: '',
    method: '',
    path: '',
  }
  const features = [
    { id: 'CY-015', groups: [] },
    { id: 'CY-016', groups: [] },
  ]
  const validate = (row: unknown) => validateCoverage({ cy: [row] }, features, {}, {})
  expect(() => validate(gap)).toThrow(/CY-016/u)
  const both = { ...gap, features: ['CY-015', 'CY-016'] }
  expect(validate(both).gaps).toEqual([both])
  expect(() => validate({ ...both, kind: 'pending' })).toThrow(Error)
  expect(() => validate({ ...both, method: 'GET', path: '/api/new' })).toThrow(Error)
})

test('JM 真人验收单独列为待核，不得代替功能操作', () => {
  const api = { ...operation, features: ['JM-003'], client: 'jm.tasks.load', path: '/api/workbench' }
  const manual = {
    ...api,
    kind: 'pending',
    entry: '',
    method: '',
    client: '',
    path: '',
    operation: '真人授权核验',
    reason: '待真人授权',
  }
  const validate = (rows: unknown[]) =>
    validateCoverage({ jm: rows }, [{ id: 'JM-003', groups: ['jm.tasks'] }], { 'jm.tasks': ['load'] }, {})
  expect(validate([api, manual]).gaps).toContainEqual(manual)
  expect(() => validate([manual])).toThrow(Error)
  expect(() => validate([api, { ...manual, entry: operation.entry }])).toThrow(Error)
})

test('工厂必须使用实际返回的方法，公共客户端可供工作台复用', () => {
  const validate = (client: string, domain = 'ic') =>
    validateCoverage(
      { [domain]: [{ ...operation, client }] },
      [{ id: 'IC-007', groups: ['shared.bundles'] }],
      { 'shared.bundles': ['bundleClient'], 'cy.editor': ['list'] },
      { 'shared.bundles.bundleClient': ['list'] },
    )
  const client = 'shared.bundles.bundleClient.list'
  expect(validate(client).operations[0]?.client).toBe(client)
  expect(() => validate(client, 'jm')).toThrow(Error)
  for (const name of ['cy.editor.list', client + 'More', 'shared.bundles.bundleClient']) {
    expect(() => validate(name)).toThrow(Error)
  }
})

test('包内新增客户端经包装函数请求也必须登记，嵌入和普通请求不能冒名', () => {
  const files = new Map([
    [root + '/ic.ts', "export * as image from '../client.ts'"],
    [
      'apps/web/lib/client.ts',
      "function read(url:string){return fetch(url)}\nexport function list(){return read('/api/items')}\nexport function create(){return fetch('/api/items',{method:'POST'})}",
    ],
  ])
  const catalog = { 'ic.image': ['list', 'create'] }
  const list = { ...operation, client: 'ic.image.list', path: '/api/items' }
  const create = { ...list, client: 'ic.image.create', method: 'POST' }
  const audit = (rows: (typeof list)[]) => auditClients(files, catalog, {}, rows).errors
  expect(audit([list, create])).toEqual([])
  expect(audit([create]).join()).toContain('ic.image.list')
  expect(audit([list, { ...create, method: 'GET' }]).length).toBeGreaterThan(0)
  expect(audit([{ ...list, path: '/api/fake' }, create]).length).toBeGreaterThan(0)
  files.set('apps/web/lib/client.ts', files.get('apps/web/lib/client.ts')! + "\nfetch('/api/stray')")
  expect(audit([list, create]).join()).toContain('/api/stray')
})

test('具名转导沿真实定义核对路径和请求，导出壳和非网络实现不能冒充', () => {
  const files = new Map([
    [root + '/ic.ts', "export * as image from '../barrel.ts'"],
    [
      'apps/web/lib/barrel.ts',
      "export { read } from './impl.ts'\nimport { list } from './impl.ts'\nexport { list as fetchList }",
    ],
    [
      'apps/web/lib/impl.ts',
      "export function read(){ return fetch('/api/items') }\nexport function list(){ return fetch('/api/items/list') }",
    ],
  ])
  const read = { ...operation, client: 'ic.image.read', method: 'GET', path: '/api/items' }
  const list = { ...operation, client: 'ic.image.fetchList', method: 'GET', path: '/api/items/list' }
  const rows = [read, list]
  const catalog = { 'ic.image': ['read', 'fetchList'] }
  expect(auditClients(files, catalog, {}, rows).errors).toEqual([])
  const mismatch = auditClients(files, catalog, {}, [{ ...read, path: '/api/other' }, list])
  expect(mismatch.errors.join()).toContain('路径不符 ic.image.read')
  files.set(
    'apps/web/lib/barrel.ts',
    "export { read } from './fake.ts'\nimport { list } from './impl.ts'\nexport { list as fetchList }",
  )
  files.set('apps/web/lib/fake.ts', "export function read(){ return '/api/items' }")
  expect(auditClients(files, catalog, {}, rows).errors.join()).toContain('找不到请求实现 ic.image.read')
})

test('同一函数的签发、取件和各端点动词必须逐条对应', () => {
  const files = new Map([
    [root + '/ic.ts', "export * as media from '../media.ts'"],
    [
      'apps/web/lib/media.ts',
      `function resolve(data){return new URL(data.grant.url)}
    export async function transfer(){
      const grant=await fetch('/api/read-grants',{method:'POST'})
      return fetch(resolve(await grant.json()),{credentials:'omit'})
    }`,
    ],
  ])
  const issue = { client: 'ic.media.transfer', method: 'POST', path: '/api/read-grants' }
  const get = { ...issue, path: '{grantUrl}', method: 'GET' }
  const audit = (rows: (typeof issue)[]) => auditClients(files, { 'ic.media': ['transfer'] }, {}, rows)
  expect(audit([issue, get]).errors).toEqual([])
  expect(audit([issue]).errors.join()).toContain('{grantUrl}')
  expect(audit([issue, { ...get, method: 'PUT' }]).errors.join()).toContain('{grantUrl}')
  expect(audit([{ ...issue, method: 'GET' }, get]).errors.join()).toContain('/api/read-grants')
})

test('参数传入的动态路径须有同一客户端、路径和动词的取件记录', () => {
  const files = new Map([
    [root + '/ic.ts', "export * as image from '../client.ts'"],
    ['apps/web/lib/client.ts', 'export function read(src:string){return fetch(src)}'],
  ])
  const row = { client: 'ic.image.read', method: 'GET', path: '/api/canvases/{id}/media/preview' }
  const trace = { ...row, path: '/api/canvases/c/media/preview' }
  const audit = (observations: (typeof trace)[]) =>
    auditClients(files, { 'ic.image': ['read'] }, {}, [row], observations).errors
  expect(audit([trace])).toEqual([])
  for (const evidence of [
    [],
    [{ ...trace, method: 'POST' }],
    [{ ...trace, client: 'ic.image.other' }],
    [{ ...trace, path: '/api/other' }],
    [{ ...trace, via: 'url' }],
  ])
    expect(audit(evidence).length).toBeGreaterThan(0)
})

test('实测请求双向匹配客户端、路径、动词，额外请求及伪造记录都阻断', () => {
  const trace = [
    { client: operation.client, method: 'GET', path: '/api/workbench/workspaces/w/workbenches/ic/projects' },
  ]
  expect(compareRequests([operation], trace)).toEqual([])
  for (const rows of [
    [],
    [{ ...operation, method: 'POST' }],
    [{ ...operation, path: operation.path + '/assets' }],
    [{ ...operation, client: 'ic.image.fetchImageAssets' }],
  ])
    expect(compareRequests(rows, trace).length).toBeGreaterThan(0)
  expect(compareRequests([operation], [...trace, { ...trace[0]!, path: '/api/unlisted' }])).toHaveLength(1)
})
