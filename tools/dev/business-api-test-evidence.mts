import { globSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  auditEntries,
  hostEntry,
  matchMedia,
  operationTests,
  testEvidence,
} from './business-api-evidence.mts'
import { operation, root, source } from './business-api-test-fixtures.mts'

test('拒绝注释、跳过、无断言和恒真测试作为证据', () => {
  const header = "import { test, expect } from 'vitest'\n"
  for (const body of [
    "// test('fake', () => expect(result).toBe(2))",
    "test.skip('fake', () => expect(result).toBe(2))",
    "test('fake', () => { fetchImageProjects('w') })",
    "test('fake', () => expect(true).toBe(true))",
    "test('fake', () => { const result=true; expect(result).toBe(true) })",
    "test('fake', () => { function unused(){expect(run()).toBe(2)} })",
    "test('fake', () => expect(result))",
    "test('fake', () => expect(button).toBeEnabled())",
    "test('fake', () => expect(response.status()).toBe(200))",
    "test('fake', () => expect(response.ok).toBe(true))",
    "test('fake', () => assert.equal(response.status, 201))",
    "test('fake', {skip:true}, () => expect(result).toBe(2))",
    "test('fake', () => expect(result).toBe(result))",
    "test('fake', () => { if(false) expect(result).toBe(2) })",
    "test('fake', () => { run(); const unused=()=>expect(run()).toBe(2) })",
    "test('fake', () => { run(); return; expect(run()).toBe(2) })",
    "test('fake', () => { run(); false && expect(run()).toBe(2) })",
    "test('fake', () => { const expect=mock; expect(run()).toBe(2) })",
    "test('fake', () => { test.skip(); expect(run()).toBe(2) })",
    "function never(){test('fake', () => expect(run()).toBe(2))}",
  ])
    expect(testEvidence(header + body)).toEqual([])
  expect(testEvidence(header + "test('real', () => expect(run()).toBe(2))")).toEqual([2])
})

test('沿实际 Playwright fixture 查找测试与断言，不信任同名函数', () => {
  const files = globSync('apps/web/test/business-ic-media-*.spec.mts')
  expect(files.length).toBeGreaterThanOrEqual(5)
  for (const file of files) expect(testEvidence(source(file), file).length, file).toBeGreaterThan(0)
  for (const header of [
    "import {expect} from 'vitest'; function test(){}",
    "import {test} from 'vitest'; function expect(){}",
    "import {test as fake, expect} from 'vitest'; const test=fakeFunction",
    "import {test,expect} from './business-ic-media-image.mts'",
  ])
    expect(testEvidence(header + "\ntest('fake',()=>expect(run()).toBe(2))", files[0])).toEqual([])
})

test('服务端边界仅支持服务端行，不抵网页操作', () => {
  const server = {
    ...operation,
    kind: 'server' as const,
    entry: '',
    client: '',
    path: '',
    method: '',
    test: 'apps/api/test/jm-009-budget-http.test.mts',
  }
  const wrong = { ...operation, kind: 'api' as const, test: 'apps/web/test/business-ic-group.spec.mts' }
  const factory = {
    ...wrong,
    test: 'apps/web/test/jm-business-api.spec.mts',
    client: 'jm.library.libraryApi.trash',
  }
  const result = auditEntries(
    [
      server,
      { ...operation, kind: 'api', test: server.test },
      wrong,
      factory,
      { ...factory, client: 'jm.library.libraryApi.rename' },
    ],
    {},
  )
  expect(result.evidence[0]?.assertions.length).toBeGreaterThan(0)
  expect(result.evidence[0]?.testScope).toBe('server')
  expect(result.errors.join()).toContain('服务端用例不能证明网页操作')
  expect(result.errors.join()).toContain('测试未关联客户端 ' + wrong.test + ' ' + wrong.client)
  expect(result.evidence[2]?.testLink).toBe('unverified')
  expect(result.evidence[3]?.testLink).toBe('client-call-static')
  expect(result.errors.join()).toContain('测试未关联客户端 ' + factory.test + ' jm.library.libraryApi.rename')
}, 30000)

test('独立示例必须从模块脚本真实调用 host 导出', () => {
  const html = source(root + '/example.html')
  expect(hostEntry(html)).toBe(true)
  for (const invalid of [
    html.replace('./host.js', './other.js'),
    html.replace('await show(', 'await other('),
    html.replace('= bindBusinessHost(', '= fake('),
    html.replace('type="module"', 'type="text/plain"'),
  ])
    expect(hostEntry(invalid)).toBe(false)
})

test('逐操作只认同用例的真实导入调用和结果断言，拒绝同名、跨用例和错动词', () => {
  const header = "import {test,expect} from 'vitest';import {image} from '../lib/business-api/ic.ts'\n"
  const run = "const result=await image.fetchImageProjects('w');"
  const check = 'expect(result.projects).toEqual([])'
  const checkTests = (body: string) =>
    operationTests(header + "test('x',async()=>{" + body + '})', 'apps/web/test/sample.spec.mts', {
      ...operation,
      kind: 'api',
    })
  expect(checkTests(run + check)).toEqual([2])
  for (const body of [
    run + 'expect(other()).toEqual([])',
    'const image=fake;' + run + check,
    "serve({method:'GET',url:'/api/other'});" + run + check,
    "const unused=()=>image.fetchImageProjects('w');expect(other()).toEqual([])",
    'const fetchImageProjects=other;expect(fetchImageProjects()).toEqual([])',
    run + "});test('else',()=>{expect(other()).toEqual([])",
    "serve({method:'POST',url:'/api/workbench/workspaces/w/workbenches/ic/projects'});" + run + check,
  ])
    expect(checkTests(body)).toEqual([])
})

test('实际页面必须能引用该操作，下载登记不能覆盖嵌入播放', () => {
  const row = { ...operation, kind: 'api' as const, entry: 'apps/web/app/workbench/NewProject.tsx' }
  const history = 'apps/web/app/workbench/[workbench]/projects/[projectId]/history/'
  const issuer = {
    ...row,
    features: ['CY-008'],
    entry: history + 'history-mutations.ts',
    client: 'cy.projectHistory.createProjectHistoryAccess',
    method: 'POST',
    path: '/api/workbench/workspaces/{workspaceId}/workbenches/cy/projects/{projectId}/history/{historyId}/access',
    test: 'apps/web/test/cy-008-pause-history-browser.test.mts',
  }
  const read = { ...issuer, entry: history + 'HistoryAccessPanel.tsx', method: 'GET', path: '{grantUrl}' }
  const report = auditEntries(
    [row, issuer, ...['video', 'preview', 'download'].map((operation) => ({ ...read, operation }))],
    {
      [issuer.client]: ['apps/web/lib/project-history-client.ts:118'],
    },
  )
  expect(report.errors.filter((error) => error.includes('HistoryAccessPanel'))).toEqual([])
  expect(new Set(report.matched.values()).size).toBe(3)
  expect(
    report.evidence.filter((r) => r.entry === read.entry).every((r) => r.assertions.length && r.mediaLine),
  ).toBe(true)
  expect(report.errors).toContain('入口未引用 ' + row.entry + ' ' + row.client)
  expect(report.media).toContainEqual(
    expect.objectContaining({ kind: 'link', expression: 'link.href = grant.url' }),
  )
  expect(report.errors.some((error) => error.includes('src={playback.url}'))).toBe(true)
}, 30000)

test('授权 GET 逐一对应页面媒体读取，中文标题、假缺口、签发请求均不能顶替', () => {
  const entry = 'apps/web/app/example.tsx'
  const sinks = [
    { path: entry, line: 12, kind: 'embed', expression: 'src={access.url}' },
    { path: entry, line: 28, kind: 'link', expression: 'href={access.url}' },
  ]
  const get = {
    ...operation,
    entry,
    client: 'cy.projectHistory.createProjectHistoryAccess',
    kind: 'api' as const,
    path: '{grantUrl}',
    operation: 'read media',
    test: 'apps/web/test/cy-008-pause-history-browser.test.mts',
  }
  const link = { ...get, operation: 'get file', mediaLine: 28 }
  expect(matchMedia(sinks, [get, link]).errors).toEqual([])
  expect(matchMedia(sinks, [link]).errors).toEqual([expect.stringContaining(':12')])
  for (const kind of ['local', 'server', 'gap'] as const)
    expect(matchMedia(sinks, [{ ...get, kind, operation: '播放和下载' }, link]).errors).toHaveLength(1)
  for (const fake of [
    { ...get, method: 'POST' },
    { ...get, path: '/api/workbench' },
    { ...get, test: '' },
    { ...get, mediaLine: 28 },
  ])
    expect(matchMedia(sinks, [fake, link]).errors.join()).toContain(':12')
})
