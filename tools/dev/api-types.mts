import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { format } from 'oxfmt'
import { API, type APIOptions } from 'typescript/unstable/sync'
import type { Operation } from './business-api-coverage.mts'
import { mounted, type Route } from './api-types-routes.mts'
import { contract } from './api-types-schema.mts'

const root = 'apps/web/lib/business-api'
const output = root + '/generated/contracts.ts'
// 只登记已核对解析后 DTO 与线上 JSON 语义的客户端。路径、方法和字段均从源码读取。
const bindings = new Map([
  ['ic.promptLibrary.deletePromptEntry', 'PromptController.deletePromptAlias'],
  ['cy.manuscript.fetchManuscriptState', 'ManuscriptController.getManuscript'],
  ['cy.manuscript.fetchManuscriptRevision', 'ManuscriptController.getRevision'],
  ['cy.manuscript.requestManuscriptAnalysis', 'ManuscriptController.analyze'],
  ['cy.manuscript.initializeManuscript', 'ManuscriptController.initManuscript'],
  ['cy.manuscript.saveManuscriptRevision', 'ManuscriptController.saveRevision'],
  ['jm.finals.composeFinalVersion', 'JmFinalCompositionController.composeFinalVideo'],
  ['jm.finals.fetchFinalCompositions', 'JmFinalCompositionController.listFinalCompositions'],
  ['jm.finals.issueFinalCompositionReadGrant', 'JmFinalCompositionController.issueFinalCompositionReadGrant'],
  ['shared.admin.updateAdminSettings', 'AdminConsoleController.updateSettings'],
  ['shared.admin.fetchAdminSettings', 'AdminConsoleController.getSettings'],
])

function directRoute(row: Pick<Operation, 'path' | 'method'>) {
  const path = row.path
    .split('?')[0]
    ?.replace(/^\/api\//u, '/v1/')
    .replace(/\{(\w+)\}/gu, ':$1')
  return row.method + ' ' + path?.replace(/\/workbenches\/(ic|cy|jm)\//u, '/workbenches/:workbench/')
}

function gapReason(kind: Operation['kind'], path: string, candidate?: Route) {
  if (kind !== 'api') return kind
  if (path.startsWith('{grantUrl}')) return '签名传输'
  return candidate ? '直连模板匹配，未绑定请求或响应投影' : '未匹配直连模板，需核对代理或动态路径'
}

function inventory(routes: Route[]) {
  const byRoute = new Map(routes.map((r) => [r.route, r]))
  assert.equal(byRoute.size, routes.length, '挂载路由重复')
  const operations = ['cy', 'ic', 'jm', 'shared'].flatMap((domain) => {
    const rows = JSON.parse(readFileSync(root + '/coverage/' + domain + '.json', 'utf8')) as Operation[]
    return rows.map(({ client, path, method, operation, kind, reason, features }) => {
      const handler = bindings.get(client)
      const candidate = kind === 'api' ? byRoute.get(directRoute({ path, method })) : undefined
      const bound = handler && candidate?.handler === handler
      if (handler && kind === 'api' && !path.startsWith('{grantUrl}'))
        assert(bound, '登记与实际挂载不匹配 ' + client + ' ' + method + ' ' + path)
      return {
        domain,
        features,
        client,
        operation,
        method,
        path,
        kind,
        ...(candidate ? { route: candidate.route } : {}),
        ...(bound ? { handler } : { reason: gapReason(kind, path, candidate), detail: reason }),
      }
    })
  })
  for (const [client, handler] of bindings) {
    assert(
      operations.some((o) => o.client === client && 'handler' in o && o.handler === handler),
      '登记与实际挂载不匹配 ' + client,
    )
  }
  return operations
}

function coverageReport(routes: Route[], operations: ReturnType<typeof inventory>) {
  const handlers = new Set(bindings.values())
  return {
    summary: {
      mounted: routes.length,
      bound: handlers.size,
      unresolved: routes.length - handlers.size,
      registered: operations.length,
      unboundApi: operations.filter((o) => o.kind === 'api' && 'reason' in o).length,
    },
    domains: [...new Set(Array.from(bindings.keys(), (k) => k.split('.')[0]))].sort((a, b) =>
      String(a).localeCompare(String(b), 'en'),
    ),
    routes: routes.map(({ route, handler, node }) => ({
      route,
      handler,
      file: relative(process.cwd(), node.getSourceFile().fileName).replaceAll('\\', '/'),
      ...(handlers.has(handler)
        ? {}
        : {
            reason: node.getText().includes('.body')
              ? '原始请求体未绑定解析器及成功响应'
              : '未绑定响应或非 JSON 传输',
          }),
    })),
    operations,
    exclusions: [
      '路径及查询参数值、请求头、错误响应、运行时校验、权限和副作用不在成功 DTO 编译检查范围内',
      '请求按客户端实际发送的解析分支核对，响应按客户端消费字段核对',
    ],
  }
}

export function generate(options?: APIOptions) {
  const api = new API(options)
  try {
    const config = resolve('apps/api/tsconfig.json')
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project)
    const routes = mounted(project)
    const operations = inventory(routes)
    const definitions = new Map<string, string>()
    const types = Array.from(bindings, ([client, handler]) => {
      const found = routes.filter((r) => r.handler === handler)
      assert(found.length === 1 && found[0], handler)
      const route = found[0]
      return (
        JSON.stringify(client) +
        ':{route:' +
        JSON.stringify(route.route) +
        '}&' +
        contract(project.checker, route, definitions)
      )
    })
    return {
      source:
        '// 由 node tools/dev/api-types.mts --write 生成。仅含浏览器成功契约。\nexport interface Contracts {\n' +
        types.join('\n') +
        '\n}\n' +
        Array.from(definitions, ([name, shape]) => 'type ' + name + '=' + shape).join('\n'),
      report: coverageReport(routes, operations),
    }
  } finally {
    api.close()
  }
}

if (import.meta.main) {
  const mode = process.argv[2] ?? '--check'
  assert(['--check', '--write', '--report'].includes(mode))
  const { source, report } = generate()
  const { code, errors } = await format(output, source, { printWidth: 110, semi: false, singleQuote: true })
  assert.deepEqual(errors, [])
  if (mode === '--write') {
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, code)
  } else
    assert(
      readFileSync(output, 'utf8') === code,
      '契约漂移，请运行 node tools/dev/api-types.mts --write 并检查差异',
    )
  if (mode === '--check')
    execFileSync(
      process.execPath,
      ['node_modules/typescript/bin/tsc', '-p', 'tools/dev/api-types.tsconfig.json'],
      { timeout: 60000, stdio: 'inherit' },
    )
  if (mode === '--report') console.log(JSON.stringify(report, null, 2))
  else
    console.log(
      '挂载路由',
      report.routes.length,
      '登记项',
      report.operations.length,
      '类型绑定',
      bindings.size,
    )
}
