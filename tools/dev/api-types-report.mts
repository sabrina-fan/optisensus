import type { Project } from 'typescript/unstable/sync'
import type { Entry } from './api-types-coverage.mts'
import { clientIndex, normalizedError, serialized } from './api-types-clients.mts'
import { inspectRoute, location } from './api-types-inspect.mts'
import { envelopes, policies } from './api-types-failures.mts'
import { backend, browser, declarations, normalized } from './api-types-emit.mts'
import { compareTypes } from './api-types-pairs.mts'
import { shapes } from './api-types-shapes.mts'
import type { Route } from './api-types-routes.mts'
import type { Legacy } from './api-types-emit.mts'

const alternative: Record<string, string> = {
  'signed-transfer': '签名地址由运行时签发，核对授权有效期、目的、撤权及实际传输',
  'web-adapter': 'Web 本地适配器，核对代理响应和外联拦截',
  local: '本地操作，验证调用结果与副作用',
  server: '服务端边界，核对守卫、权限和代理转发',
  gap: '登记缺口，补实际调用和测试证据',
  pending: '待确认入口，回到功能工单取证',
  ambiguous: '存在多个路由候选，核对代理转发的实际路径',
  unmatched: '无匹配挂载，核对代理的原生传输或方法切换',
  mounted: '按登记测试核对序列化、响应解析及错误处理',
}
const blocker: Record<string, string> = {
  'signed-transfer': '地址由运行时签发，不是静态后端路由',
  'web-adapter': '路径未命中挂载表或已知代理适配器',
  local: '登记为本地操作，不发起浏览器 API 调用',
  server: '登记为服务端边界，不经过共享浏览器客户端',
  gap: '登记为缺口，未记录实际浏览器 API 入口',
  pending: '登记为待确认入口，尚缺真实调用证据',
  ambiguous: '存在多个同分挂载候选，无法无歧义绑定',
  unmatched: '路径未命中挂载路由，核对代理转发和动态传输',
}
type Inspection = ReturnType<typeof inspectRoute>
type Wire = ReturnType<typeof backend>
type Relation = ReturnType<typeof compareTypes>

function gaps(route: Route, server: Inspection, wire: Wire) {
  const reasons = [...server.gaps]
  if (!server.success.length) reasons.push(route.handler + ' 未定位静态成功体，检查动态返回或流式传输')
  if (server.body && !server.parsed.some((e) => e.channel === 'body'))
    reasons.push('读取原始 body，未定位具名解析器')
  if (server.query && !server.parsed.some((e) => e.channel === 'query'))
    reasons.push('动态查询参数，未定位解析 DTO')
  for (const [key, issues] of Object.entries(wire.gaps))
    for (const issue of issues) reasons.push(key + ': ' + issue.slice(0, 180))
  return [...new Set(reasons)]
}

function dimensions(text: string, definitions: Map<string, string>) {
  const visited = new Set<string>()
  const fields = new Set<string>()
  const codes = new Set<string>()
  function visit(value: string) {
    for (const name of value.match(/\b(?:Dto|Policy)_[a-f0-9]{16}\b/gu) ?? []) {
      if (visited.has(name)) continue
      visited.add(name)
      visit(definitions.get(name) ?? '')
    }
    for (const m of value.matchAll(/"(\w+)"\??:/gu)) if (m[1]) fields.add(m[1])
    for (const m of value.matchAll(/"(?:[A-Z][A-Z_0-9]{3,}|[a-z]+(?:_[a-z]+)+)"/gu))
      codes.add(m[0].slice(1, -1))
  }
  visit(text)
  const names = [...fields, ...codes]
  return {
    permissions: names.filter((k) =>
      /^(can[A-Z]|role|permissions|authorized|entitlement|FORBIDDEN|UNAUTHORIZED)/u.test(k),
    ),
    pagination: names.filter((k) => /cursor|^page|^limit$|^offset$|^total|hasMore/iu.test(k)),
    versions: names.filter((k) => /version|revision|STALE|CONFLICT/iu.test(k)),
    states: names.filter((k) => /status|state|progress/iu.test(k)),
  }
}

function summary(
  routes: { classification: string }[],
  operations: { classification: string; kind: string; bound: boolean; check?: string | undefined }[],
) {
  const counts = (rows: { classification: string }[]) =>
    Object.fromEntries(
      [...new Set(rows.map((o) => o.classification))].map((k) => [
        k,
        rows.filter((o) => o.classification === k).length,
      ]),
    )
  return {
    mounted: routes.length,
    registered: operations.length,
    browserRoutes: routes.filter((r) => r.classification !== 'no-browser-registration').length,
    apiEntries: operations.filter((o) => o.kind === 'api').length,
    routes: counts(routes),
    entries: counts(operations),
    checks: counts(operations.map((o) => ({ classification: o.check ?? 'none' }))),
    pairedEntries: operations.filter((o) => o.check).length,
    unboundApi: operations.filter((o) => o.kind === 'api' && !o.check).length,
  }
}

function clientChecks(pairs: Relation, bound: boolean) {
  if (bound) return 'explicit'
  if (pairs.requests.length && pairs.responses.length) return 'body+result'
  if (pairs.responses.length) return 'result'
  if (pairs.requests.length) return 'body'
  return undefined
}

function issueText(result: Relation, model: { gaps: string[] }) {
  const issues = [result.requestIssue, result.responseIssue].flatMap((issue) =>
    issue ? [issue.from + ' → ' + issue.to + ': ' + issue.differences.slice(0, 3).join('；')] : [],
  )
  return [...new Set([...issues, ...model.gaps.map((g) => '客户端 ' + g)])].slice(0, 3).join(' / ')
}

function unmountedReason(row: Entry) {
  const base = blocker[row.classification] ?? alternative[row.classification]
  const detail = row.reason?.trim() ?? ''
  return detail ? base + '；' + detail : base
}

function operationReason(row: Entry, check: string | undefined, result: Relation, model: { gaps: string[] }) {
  if (row.classification !== 'mounted') return unmountedReason(row)
  if (check === 'explicit') return
  const what =
    check === 'body+result'
      ? '仅验证请求与成功投影，未覆盖全部返回：'
      : check === 'result'
        ? '未证明序列化参数：'
        : check === 'body'
          ? '未证明返回结果：'
          : '未证明请求或返回：'
  const detail = issueText(result, model)
  return detail ? what + detail : what + '未定位可证明的请求 DTO 或静态成功体'
}

function serverEvidence(
  context: {
    checker: Project['checker']
    policy: ReturnType<typeof policies>
    pool: ReturnType<typeof shapes>
  },
  routes: Route[],
  rows: Entry[],
) {
  const { checker, policy, pool } = context
  const registry = new Map<string, string>()
  const servers = new Map<string, Inspection>()
  const rules = new Map<string, ReturnType<typeof policy>>()
  const routeReport = routes.map((r) => {
    const entries = rows.filter((o) => o.route === r.route)
    const basic = {
      route: r.route,
      handler: r.handler,
      source: location(r.node),
      file: location(r.node).split(':')[0],
    }
    if (!entries.length)
      return {
        ...basic,
        classification: 'no-browser-registration',
        reason: '未匹配浏览器 API 登记，不发布该路由',
        verification: '核对服务端路由测试、守卫与登记归属',
      }
    const server = inspectRoute(checker, r)
    servers.set(r.route, server)
    const failures = policy(server.chain)
    for (const f of failures) rules.set(f.source, [f])
    const wire = backend(pool, server, failures)
    if (wire.text) registry.set(r.route, wire.text)
    const missing = gaps(r, server, wire)
    return {
      ...basic,
      classification: routeClass(server, wire),
      typed: Boolean(wire.text),
      verification: [...new Set(entries.map((e) => e.test || alternative.mounted))],
      reason: missing.length ? missing.join('；') : undefined,
      services: server.chain.slice(1).map(location),
      parsed: server.parsed.map(({ label, channel, source }) => ({ label, channel, source })),
      success: server.success.map(({ label, source }) => ({ status: label, source })),
      guards: server.guards,
      policies: failures.map((f) => f.source),
      httpFailure: server.http,
      ...dimensions(wire.text ?? '', pool.definitions),
    }
  })
  return { registry, servers, rules, routeReport }
}

export function expanded(project: Project, routes: Route[], rows: Entry[], legacy?: Legacy) {
  const checker = project.checker
  const pool = shapes(checker)
  const policy = policies(checker)
  const errors = envelopes(project, pool)
  const common = normalizedError(project)
  const shared = {
    normalizedFailure: normalized(checker, pool, common.root),
    httpFailure: errors.map((e) => e.body).join(' | '),
  }
  const { registry, servers, rules, routeReport } = serverEvidence({ checker, policy, pool }, routes, rows)
  const signatures = new Map<string, string>()
  const clients = clientIndex(project, new Set(rows.filter((r) => r.route).map((o) => o.client)))
  const evidence = clientEvidence({ project, pool, clients, signatures, servers }, rows)
  const portable = declarations(
    pool,
    new Map([
      ['Backend', registry],
      ['Browser', signatures],
    ]),
    shared,
    legacy,
  )
  return {
    portable,
    checks: evidence.checks,
    report: {
      domains: [...new Set(rows.map((r) => r.domain))],
      summary: {
        ...summary(routeReport, evidence.operations),
        typedRoutes: registry.size,
        typedClients: signatures.size,
        policyRules: [...rules.values()].flat().length,
      },
      routes: routeReport,
      operations: evidence.operations,
      policyCatalog: [...rules.values()].flat(),
      httpFailures: errors,
      normalizedFailure: common.source,
      exclusions: [
        '仅解析静态挂载及 JSON 类型，解析后 DTO 不自动等同于原始请求。Projection 仅包含可证明字段。',
        '守卫错误表是候选规则，未证明每个分支实际可达。verification 为替代验证入口，未执行运行时验收。',
      ],
    },
  }
}

function routeClass(server: Inspection, wire: Wire) {
  if (!server.success.length) return 'dynamic-or-stream'
  if (!wire.text?.includes('success')) return 'opaque-success'
  if (wire.gaps.success.length) return 'partial-success'
  return 'closed-success'
}

type Context = {
  project: Project
  pool: ReturnType<typeof shapes>
  clients: ReturnType<typeof clientIndex>
  signatures: Map<string, string>
  servers: Map<string, Inspection>
}
function clientEvidence(context: Context, rows: Entry[]) {
  const { project, pool, clients, signatures, servers } = context
  const checks = new Map<string, Relation>()
  const operations = rows.map((row) => {
    const client = clients.get(row.client)
    const server = row.route && servers.get(row.route)
    const verification = row.test || alternative[row.classification]
    if (!server || !client)
      return {
        ...row,
        verification,
        reason:
          row.classification === 'mounted'
            ? client
              ? '服务端未定位到对应挂载处理链'
              : '未解析到唯一 BusinessApi 客户端签名，核对导出、重载与域映射'
            : unmountedReason(row),
      }
    const sent = serialized(project.checker, client)
    const model = browser(pool, client, sent)
    if (model.text) signatures.set(row.client, model.text)
    const key = row.client + ' ' + row.route
    const pairs = checks.get(key) ?? compareTypes(project.checker, pool, client, server, sent)
    checks.set(key, pairs)
    const check = clientChecks(pairs, row.bound)
    return {
      ...row,
      verification,
      check,
      clientSource: client.source,
      serialized: sent.map((s) => s.label),
      reason: operationReason(row, check, pairs, model),
      clientGaps: model.gaps,
      detail: row.reason,
      dimensions: dimensions(model.text ?? '', pool.definitions),
      guards: server.guards,
      matching: {
        request: pairs.requests.length,
        response: pairs.responses.length,
        requestIssue: pairs.requestIssue,
        responseIssue: pairs.responseIssue,
      },
    }
  })
  return { operations, checks }
}
