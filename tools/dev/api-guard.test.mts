import assert from 'node:assert/strict'
import { test } from 'vitest'
import { regressions } from './api-guard.mts'
import { inspectSource } from './api-guard-source.mts'

const page = 'apps/web/app/ic-001/page.tsx'
const html = 'apps/web/public/demo/index.html'
const client = 'apps/web/lib/example.ts'
const registered = {
  locations: [client + ':1'],
  client: 'ic.example.read',
  method: 'GET',
  path: '/api/example',
}

test('React 与独立页面可复用共享层，注释、文案和数据块不发请求', () => {
  assert.deepEqual(inspectSource(page, "// fetch(url)\nconst help = 'fetch(x)'; read()", []), [])
  assert.deepEqual(
    inspectSource(
      html,
      `<script type="application/json">{"fetch":"x"}</script>
    <script type="module">import { example } from './ic.js'; example.read()</script>`,
      [],
    ),
    [],
  )
})

test('仅声明接口类型的生成契约不按可执行业务地址误报，同名手写文件和相邻文件仍检查', () => {
  const generated = 'apps/web/lib/business-api/generated/contracts.ts'
  const source =
    '// 由 node tools/dev/api-types.mts --write 生成。\ndeclare namespace Contracts {\n' +
    'type Route = "/v1/workbench/workspaces/:workspaceId"\n}'
  assert.deepEqual(inspectSource(generated, source, []), [])
  assert.ok(inspectSource(generated, source.split('\n').slice(1).join('\n'), []).length)
  assert.ok(
    inspectSource(
      generated.replace('contracts.ts', 'other.ts'),
      'const route = "/v1/workbench/workspaces/:workspaceId"',
      [],
    ).length,
  )
})

test('从实际调用定位绕行，包括别名、事件流和独立脚本', () => {
  for (const [file, source] of [
    [page, "const run = globalThis['fetch']; run(path)"],
    [page, 'const {fetch: run} = window; run(path)'],
    [page, 'navigator.sendBeacon(url)'],
    [page, "requestJson('/api/workbench')"],
    [html, '<SCRIPT>new EventSource(path)</SCRIPT>'],
    [html, '<button onclick="fetch(url)">ok</button>'],
    [html, '<form action="/api/example"></form>'],
    ['apps/web/public/demo/main.js', 'new XMLHttpRequest()'],
    ['apps/web/lib/business-api/example.html', '<script>new WebSocket(url)</script>'],
  ] as const) {
    const errors = inspectSource(file, '\n' + source, [])
    assert.ok(
      errors.some((error) => error.startsWith(file + ':2 ')),
      source,
    )
  }
})

test('同文件同一行的另一函数、同函数新路径和重复请求不能借用客户端登记', () => {
  const ok = "function read(){return fetch('/api/example')}"
  assert.deepEqual(inspectSource(client, ok, [registered]), [])
  for (const extra of [
    "fetch('/api/other')",
    "fetch('/api/example', {method:'DELETE'})",
    "fetch('/api/example')",
    'fetch(url)',
  ]) {
    assert.ok(inspectSource(client, ok.replace('return', extra + '; return'), [registered], ok).length)
  }
  assert.ok(inspectSource(client, ok + ' function other(){fetch(url)}', [registered], ok).length)
})

test('本地读取只允许原调用，不能复用同名变量替换请求或追加调用', () => {
  const path = 'apps/web/app/ic-003/media-lab/use-waveform.ts'
  const before = 'function load(src){return fetch(src)}'
  assert.deepEqual(inspectSource(path, before, [], before), [])
  for (const edit of ["fetch(src,{method:'POST'})", 'fetch(src);fetch(src)', "fetch('/api/x')"]) {
    assert.ok(inspectSource(path, before.replace('fetch(src)', edit), [], before).length)
  }
})

const row = {
  ...registered,
  features: ['IC-001'],
  operation: 'read',
  kind: 'api',
  entry: page,
  test: 'example.test.ts',
  verification: 'synthetic-fetch',
  testLink: 'client-result-static',
}
const report = {
  rows: [row],
  errors: [],
  review: ['ic.example.read 动态调用或嵌入'],
  staticOnly: [],
  remaining: ['server.ts'],
}

test('逐项对照，等量替换、局部失去动态证据及新增缺口均须阻断', () => {
  assert.deepEqual(regressions(report, report), [])
  for (const change of [
    { path: '/api/different' },
    { features: ['IC-002'] },
    { test: '' },
    { entry: '' },
    { verification: 'static' },
    { testLink: 'unverified' },
    { kind: 'local' },
  ]) {
    assert.ok(
      regressions(report, { ...report, rows: [{ ...row, ...change }] }).length,
      JSON.stringify(change),
    )
  }
  for (const field of ['errors', 'review', 'staticOnly', 'remaining']) {
    assert.ok(regressions(report, { ...report, [field]: ['new'] }).length, field)
  }
})

test('历史缺口允许补齐，不能移给另一操作或悄悄移除', () => {
  const gap = {
    ...row,
    kind: 'gap',
    entry: '',
    test: '',
    client: '',
    path: '',
    method: '',
    verification: 'static',
    testLink: 'unverified',
  }
  const previous = { ...report, rows: [gap] }
  assert.deepEqual(regressions(previous, report), [])
  assert.ok(regressions(previous, { ...report, rows: [] }).length)
  assert.ok(regressions(previous, { ...report, rows: [row, { ...gap, operation: 'unknown' }] }).length)
})

test('共享传输底层的别名、命名空间和已有绕行逐个核对', () => {
  const file = 'apps/web/app/ic-015/remake/remake-replica-speech.ts'
  const before =
    "import {requestJson} from '../../../lib/remake-http.ts';function speechProfiles(){return requestJson('/api/workbench', { signal: AbortSignal.timeout(5000) })}"
  const legacy: string[] = []
  assert.deepEqual(inspectSource(file, before, [], before, legacy), [
    file + ':1 页面直调底层传输 requestJson',
  ])
  assert.equal(legacy.length, 1)
  assert.equal(inspectSource(file, before + ';requestJson(path)', [], before).length, 2)
  for (const code of [
    "import {requestJson as send} from '../../../lib/remake-http.ts';send(path)",
    "import * as http from '../../../lib/image-creation-http.ts';http.requestImageJson(url)",
  ])
    assert.ok(inspectSource(page, code, []).length)
})

test('服务端与守卫只保留原调用点，不能按文件名、路由或参数名放过新增请求', () => {
  const file = 'apps/web/app/api/status/route.ts'
  const source = 'function GET(){return fetch(url)}'
  assert.deepEqual(inspectSource(file, source, [], source), [])
  assert.ok(inspectSource(file, source + ';fetch(url)', [], source).length)
  assert.ok(inspectSource(page, source, [], source).length)
  assert.ok(inspectSource(html, '<script data-type="application/json">fetch(url)</script>', []).length)
})

test('lib 普通辅助函数不能借共享客户端文件追加底层调用', () => {
  const source = "import {requestJson} from './remake-http.ts'\nfunction helper(){return requestJson(path)}"
  assert.ok(inspectSource(client, source, [registered]).length)
})

test('相同地址换参数追加一次、已登记函数内拼接新地址均需单独核查', () => {
  const before = "function read(){return fetch('/api/example')}"
  assert.ok(
    inspectSource(
      client,
      before.replace('return', "fetch('/api/example',{signal}); return"),
      [registered],
      before,
    ).length,
  )
  const header = "import {requestJson} from './remake-http.ts'\n"
  const prior = header + "function read(){return requestJson(base+'/example')}"
  const changed = prior.replace('return', "requestJson(base+'/unknown'); return")
  assert.ok(inspectSource(client, changed, [{ ...registered, locations: [client + ':2'] }], prior).length)
})

test('路由类型声明不发请求，运行时字面量仍需登记', () => {
  const source = "interface Contract {route:'GET /v1/example'}"
  assert.deepEqual(inspectSource(client, source, []), [])
  assert.ok(inspectSource(client, source + "; const url='/v1/example'", []).length)
})

test('只接受已登记服务端目的地迁移到单一 BFF 转发，拒绝重复或改址', () => {
  const file = 'apps/web/lib/library-proxy.ts'
  const url = '`${input.baseUrl}${path}${input.url.search}`'
  const old = 'function run(){return fetch(' + url + ', streamingInit(options))}'
  const now = 'function run(){return forwardBusiness({send: (init) => fetch(' + url + ', init)})}'
  assert.deepEqual(inspectSource(file, now, [], old), [])
  for (const change of [now + now, now.replace('baseUrl', 'other'), now.replace(', init)', ', options)')])
    assert.ok(inspectSource(file, change, [], old).length)
  assert.ok(inspectSource(page, now, [], old).length)
})

const stop = {
  ...row,
  features: ['CY-015'],
  operation: '停止图书创作',
  entry: '',
  client: 'cy.bookBatch.stopStudioCreationRun',
  method: 'POST',
  path: '/api/workbench/workspaces/{workspaceId}/workbenches/cy/books/{bookId}/creation/runs/{runId}/stop',
  test: 'apps/web/test/cy-015-stop.test.mts',
  clientAssertionLines: [15],
  observations: [{ index: 0, via: 'fetch' }],
}
const stopReview = stop.client + ' 路径由调用方提供 api,workbench,workspaces,workbenches,books'
const observedStop = {
  client: stop.client,
  method: stop.method,
  path: '/api/workbench/workspaces/w/workbenches/cy/books/b/creation/runs/r/stop',
}
const sdk = { ...report, trace: [observedStop], rows: [row, stop], review: [...report.review, stopReview] }

test('CY-015 新 SDK 有定向结果断言和真实导出请求观察，单独保留页面缺证', () => {
  assert.deepEqual(regressions(report, sdk), [])
  for (const trace of [
    [],
    [{ ...observedStop, method: 'GET' }],
    [{ ...observedStop, path: '/api/workbench' }],
    [{ ...observedStop, client: 'cy.bookBatch.other' }],
  ])
    assert.ok(regressions(report, { ...sdk, trace }).some((error) => error.includes('新增缺口')))
  for (const change of [
    { test: '' },
    { verification: 'static' },
    { testLink: 'unverified' },
    { clientAssertionLines: [] },
    { observations: [] },
    { observations: [{ index: 0, via: 'url' }] },
    { method: 'GET' },
    { path: '/api/workbench' },
    { features: ['CY-012'] },
    { client: 'cy.bookBatch.other' },
    { kind: 'gap' },
  ]) {
    assert.ok(
      regressions(report, { ...report, trace: [observedStop], rows: [row, { ...stop, ...change }] }).length,
      JSON.stringify(change),
    )
  }
  assert.ok(regressions(report, { ...sdk, review: [stop.client + ' 委托发送'] }).length)
  assert.ok(regressions(report, { ...sdk, rows: [row, stop, { ...stop, operation: '另一操作' }] }).length)
  assert.ok(
    regressions({ ...sdk, rows: [row, { ...stop, entry: page }] }, sdk).some((e) => e.includes('覆盖倒退')),
  )
  assert.ok(
    regressions(report, { ...sdk, rows: [{ ...row, entry: '' }, stop] }).some((e) => e.includes('覆盖倒退')),
  )
})
