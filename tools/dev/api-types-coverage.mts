import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Operation } from './business-api-coverage.mts'
import type { Route } from './api-types-routes.mts'

const adapters = [
  [/^\/api\/auth\//u, '/api/auth/', 'identity-proxy.ts'],
  [
    /^\/api\/ic\/canvas\/([^/]+)\//u,
    '/v1/workbench/workspaces/$1/workbenches/ic/',
    'canvas-archive-proxy.ts',
  ],
  [/^\/api\/cy\/frame-jobs\//u, '/v1/workbench/workspaces/', 'frame-jobs-route.ts'],
  [/^\/api\/cy\/library\//u, '/v1/workbench/workspaces/', 'library-proxy.ts'],
  [
    /^\/api\/depth-video\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/u,
    '/v1/workbench/workspaces/$1/workbenches/$2/projects/$3/depth-jobs/$4/video',
    'depth-video-proxy.ts',
  ],
  [/^\/admin\/bundles\/api/u, '/v1/admin/bundles', '../app/admin/bundles/api/[[...path]]/route.ts'],
  [/^\/api\/workbench(?=\/|$)/u, '/v1/workbench', 'identity-proxy.ts'],
] as const

function upstream(path: string) {
  const plain = path.split('?')[0] ?? ''
  const adapter = adapters.find(([pattern]) => pattern.test(plain))
  if (!adapter) return
  const [pattern, replacement, file] = adapter
  let target = plain.replace(pattern, replacement)
  if (file === 'frame-jobs-route.ts') target = target.replace('/frame-jobs/assets', '/assets')
  return { target, adapter: 'apps/web/lib/' + file }
}

function match(routes: Route[], row: Operation) {
  if (row.kind !== 'api') return
  const proxy = upstream(row.path)
  if (!proxy) return
  const parts = (row.method + ' ' + proxy.target).split('/')
  const candidates = routes.filter((r) => {
    const segments = r.route.split('/')
    return segments.length === parts.length && segments.every((s, i) => s === parts[i] || s.startsWith(':'))
  })
  const score = (r: Route) => r.route.split('/').filter((s) => !s.startsWith(':')).length
  const best = candidates.filter((r) => score(r) === Math.max(...candidates.map(score)))
  return { ...proxy, route: best.length === 1 ? best[0]?.route : undefined, ambiguous: best.length > 1 }
}

function classify(row: Operation, matchResult: ReturnType<typeof match>) {
  if (row.kind !== 'api') return row.kind
  if (row.path.startsWith('{grantUrl}')) return 'signed-transfer'
  if (!matchResult) return 'web-adapter'
  if (matchResult.ambiguous) return 'ambiguous'
  return matchResult.route ? 'mounted' : 'unmatched'
}

function requiresMatch(row: Operation) {
  return row.kind === 'api' && !row.path.startsWith('{grantUrl}')
}

export function inventory(routes: Route[], bindings: Map<string, string>) {
  const byRoute = new Map(routes.map((r) => [r.route, r]))
  assert.equal(byRoute.size, routes.length, '挂载路由重复')
  const operations = ['cy', 'ic', 'jm', 'shared'].flatMap((domain) => {
    const file = 'apps/web/lib/business-api/coverage/' + domain + '.json'
    const rows = JSON.parse(readFileSync(file, 'utf8')) as Operation[]
    return rows.map((row, index) => {
      const proxy = match(routes, row)
      const classification = classify(row, proxy)
      const handler = bindings.get(row.client)
      const candidate = byRoute.get(proxy?.route ?? '')
      const bound = handler !== undefined ? candidate?.handler === handler : false
      if (handler && requiresMatch(row))
        assert(bound, '登记与实际挂载不匹配 ' + row.client + ' ' + row.method + ' ' + row.path)
      return {
        ...row,
        domain,
        source: file + '#/' + index,
        classification,
        adapter: proxy?.adapter,
        route: proxy?.route,
        handler: candidate?.handler,
        bound,
      }
    })
  })
  for (const [client] of bindings)
    assert(
      operations.some((o) => o.client === client && o.bound),
      '登记与实际挂载不匹配 ' + client,
    )
  return operations
}
export type Entry = ReturnType<typeof inventory>[number]
