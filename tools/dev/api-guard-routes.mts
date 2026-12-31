import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { API } from 'typescript/unstable/sync'
import { mounted } from './api-types-routes.mts'
import type { Binding } from './api-guard-source.mts'

type Mount = { route: string; handler: string }
type Inventory = { routes: Mount[]; rows: Binding[] }

export function readRoutes(root: string) {
  const json = execFileSync(process.execPath, [import.meta.filename], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60000,
  })
  return JSON.parse(json) as Mount[]
}

if (import.meta.main) {
  const api = new API()
  try {
    const config = resolve('apps/api/tsconfig.json')
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config)
    assert(project, config)
    const routes = mounted(project).map(({ route, handler }) => ({ route, handler }))
    assert(routes.length, '未读取到实际挂载路由')
    console.log(JSON.stringify(routes))
  } finally {
    api.close()
  }
}

// 只换算已知代理的 HTTP 地址。授权地址不是服务端挂载，原生读取仍由双向报告查证。
function upstream(path: string) {
  return path
    .split('?')[0]!
    .replace(/^\/api\/workbench(?=\/|$)/u, '/v1/workbench')
    .replace(
      /^\/api\/ic\/canvas\/([^/]+)\/canvases(?=\/|$)/u,
      '/v1/workbench/workspaces/$1/workbenches/ic/canvases',
    )
    .replace(
      /^(\/api\/cy\/frame-jobs\/[^/]+\/workbenches\/cy\/projects\/[^/]+)\/frame-jobs(\/assets\/uploads(?:\/[^/]+(?:\/(?:grant|complete))?)?)$/u,
      '$1$2',
    )
    .replace(/^\/api\/cy\/(library|frame-jobs)\//u, '/v1/workbench/workspaces/')
    .replace(
      /^\/api\/depth-video\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/u,
      '/v1/workbench/workspaces/$1/workbenches/$2/projects/$3/depth-jobs/$4/video',
    )
    .replace(/^\/admin\/bundles\/api(?=\/|$)/u, '/v1/admin/bundles')
}

function routeIndex(routes: Mount[], errors: string[]) {
  const mounts = new Map<string, Mount>()
  for (const mount of routes) {
    const key = mount.route.replace(/:[^/]+/gu, ':')
    const previous = mounts.get(key)
    if (previous) errors.push('重复挂载 ' + key + ' ' + previous.handler + ' ' + mount.handler)
    mounts.set(key, mount)
  }
  // 明确的静态路径优先于同层参数。
  return Array.from(mounts, ([key, mount]) => ({ parts: key.split('/'), mount })).sort(
    (a, b) => a.parts.filter((p) => p === ':').length - b.parts.filter((p) => p === ':').length,
  )
}

function resolveMount(key: string, index: ReturnType<typeof routeIndex>) {
  const parts = key.split('/')
  return index.find(
    (candidate) =>
      candidate.parts.length === parts.length &&
      candidate.parts.every((part, i) => part === parts[i] || part === ':'),
  )?.mount
}

type Definitions = Map<string, Set<string>>
type Implementations = Map<string, Definitions>

function inventory({ routes, rows }: Inventory, errors: string[]) {
  const index = routeIndex(routes, errors)
  const unmatchedRoutes = new Set(routes.map((r) => r.route))
  const unmatchedClients = new Set<string>()
  const implementations = new Map<string, Definitions>()
  for (const row of rows) {
    if (!row.client || row.path.startsWith('{grantUrl}')) continue
    const key = row.method + ' ' + upstream(row.path).replace(/\{[^}]+\}/gu, ':')
    const mount = resolveMount(key, index)
    if (mount) unmatchedRoutes.delete(mount.route)
    else unmatchedClients.add(row.client + ' ' + row.method + ' ' + row.path)
    // 同一导出可供多个页面、操作或别名使用。第一处位置是客户端定义，后续位置可能只是共用传输。
    const location = row.locations[0]
    if (!location) {
      errors.push('缺少客户端实现 ' + row.client)
      continue
    }
    const definitions = implementations.get(key) ?? new Map<string, Set<string>>()
    const clients = definitions.get(location) ?? new Set<string>()
    clients.add(row.client)
    definitions.set(location, clients)
    implementations.set(key, definitions)
  }
  return { unmatchedRoutes, unmatchedClients, implementations }
}

// 客户端符号跨版本稳定，源码行号仅用于区分同一版本中的定义。合并旧实现不能抵消新增副本。
function addedCopy(previous: Definitions | undefined, current: Definitions) {
  if (!previous || current.size > previous.size) return true
  const seen = new Set<string>()
  for (const clients of current.values()) {
    const prior = [...previous].filter(([, names]) => [...names].some((name) => clients.has(name)))
    if (!prior.length) return true
    for (const [location] of prior) {
      if (seen.has(location)) return true
      seen.add(location)
    }
  }
  return false
}

function duplicateClients(old: Implementations, current: Implementations, errors: string[]) {
  const multiple = []
  for (const [key, definitions] of current) {
    if (definitions.size < 2) continue
    multiple.push({ key, definitions: [...definitions.keys()] })
    if (addedCopy(old.get(key), definitions))
      errors.push('重复实现 ' + key + ' ' + [...definitions.keys()].join(', '))
  }
  return multiple
}

export function checkInterfaces(before: Inventory, after: Inventory) {
  const errors: string[] = []
  const old = inventory(before, errors)
  const current = inventory(after, errors)
  const mountedNow = new Set(after.routes.map((r) => r.route))
  for (const { route } of before.routes) if (!mountedNow.has(route)) errors.push('挂载消失 ' + route)
  for (const route of current.unmatchedRoutes)
    if (!old.unmatchedRoutes.has(route)) errors.push('接口缺少客户端登记 ' + route)
  for (const client of current.unmatchedClients)
    if (!old.unmatchedClients.has(client)) errors.push('客户端缺少挂载 ' + client)
  const multiple = duplicateClients(old.implementations, current.implementations, errors)
  return {
    errors,
    unmatchedRoutes: [...current.unmatchedRoutes],
    unmatchedClients: [...current.unmatchedClients],
    multiple,
  }
}
