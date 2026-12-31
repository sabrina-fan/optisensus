import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { readInventory } from './business-api.mts'
import { grantErrors, inspectCoverage, type Operation } from './business-api-coverage.mts'
import { auditEntries } from './business-api-evidence.mts'
import { auditClients } from './business-api-clients.mts'
import { matches, compareRequests } from './business-api-probes.mts'
import { generate } from './api-types.mts'
import { base, domains, readTypes } from './api-docs-types.mts'
import { examples } from './api-docs-examples.mts'

const mode = process.argv[2] ?? '--check'
assert(['--check', '--write'].includes(mode))
const read = (file: string) => readFileSync(file, 'utf8')
const features = domains.flatMap((domain) =>
  Object.entries(readInventory(domain)).map(([id, names]) => ({
    id,
    domain,
    groups: names.map((name) => (name.includes('.') ? name : domain + '.' + name)),
  })),
)
const titles = new Map(
  Array.from(
    read('docs/Optisensus.md').matchAll(/^\| ((?:IC|JM|CY|SH|PL)-\d+) \| 【[^】]+】([^|]+)\|/gmu),
    (m) => [m[1], m[2]?.trim()],
  ),
)
assert.equal(features.length, titles.size)
const manifests = Object.fromEntries(
  domains.map((domain) => [domain, JSON.parse(read(base + 'coverage/' + domain + '.json')) as Operation[]]),
)
const rows = Object.values(manifests).flat()
const factories = new Set(
  rows
    .filter((r) => r.client.split('.').length === 4)
    .map((r) => r.client.slice(0, r.client.lastIndexOf('.'))),
)
const clients = readTypes(factories)
assert.deepEqual(new Set(features.flatMap((f) => f.groups)), new Set(Object.keys(clients.catalog)))
const { errors, gaps } = inspectCoverage(manifests, features, clients.catalog, clients.factories)
assert(!errors.length, errors.join('\n'))
const { report } = generate()
const { files, runtime, probes, trace } = await examples()
for (const names of Object.values(clients.catalog)) names.sort()
assert.deepEqual(runtime, clients.catalog)
for (const probe of probes)
  assert(
    rows.some((row) => matches(row, probe)),
    probe.client,
  )
console.log(features.length, clients.types.size, rows.length, gaps.length, report.summary)

const history = read('.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv').trim().split('\n').slice(1)
const key = (parts: string[]) => JSON.stringify(parts)
const prior = new Map(
  history.map((line) => {
    const cells = line.split('\t')
    return [key([...cells.slice(1, 7), ...cells.slice(8, 10)].map((c) => (c === '—' ? '' : c))), cells]
  }),
)
const historical = (r: Operation) =>
  prior.get(key([r.features.join(','), r.operation, r.entry, r.client, r.method, r.path, r.test, r.kind]))
const historyFile = '../../.scratch/delivery/evidence/ENG-API-INTEGRATION/matrix.tsv'
const observed = new Map(
  read('.scratch/delivery/evidence/ENG-API-INTEGRATION/requests-observed.tsv')
    .trim()
    .split('\n')
    .slice(1)
    .map((line, i) => {
      const cols = line.split('\t')
      return [key(cols.slice(0, 4)), i + 2]
    }),
)
const routes = new Map(report.routes.map((r, i) => [r.route, { ...r, id: 'r' + (i + 1) }]))
const projected = new Map(report.operations.map((o) => [key([o.client, o.method, o.path]), o]))
assert.equal(rows.length, report.operations.length)
for (const t of trace)
  assert(
    rows.some((r) => matches(r, t)),
    t.client,
  )
const observedRows = rows.filter((r) => trace.some((t) => matches(r, t)))
const audit = auditClients(files, runtime, clients.factories, rows, trace)
const playback = new Set(trace.filter((t) => t.value === 'runs[].playback.url').map((t) => t.client))
const entries = auditEntries(rows, audit.sources, audit.dependencies, playback, audit.directGrants)
const native = entries.matched
const linked = new Map(rows.map((row, i) => [row, entries.evidence[i]]))
assert.deepEqual(
  [
    ...audit.errors,
    ...entries.errors,
    ...grantErrors(rows, new Set([...observedRows, ...native.keys()])),
    ...compareRequests(
      rows.filter((r) => !native.has(r) || observedRows.includes(r)),
      trace,
    ),
  ],
  [],
)
console.log('原生消费静态匹配', native.size)
const link = (label: string, url: string) => '[' + label + '](' + url + ')'
const src = (label: string, file: string) => (file ? link(label, '../../' + file) : '—')
const code = (s: string) => '\x60' + s.replaceAll('|', '\\|') + '\x60'
const heading = (title: string) =>
  '# ' +
  title +
  '\n\n[手册与状态口径](README.md) · [功能地图](map.md) · [服务端](routes.md) · 由 tools/dev/api-docs.mts 生成\n\n'
const table = (cols: string) =>
  '| ' +
  cols +
  ' |\n|' +
  cols
    .split('|')
    .map(() => '---|')
    .join('') +
  '\n'
const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ')
const ids = new Map(rows.map((r, i) => [r, 'op' + (i + 1)]))
const typeIds = new Map([...clients.types.keys()].sort().map((name, i) => [name, 'fn' + (i + 1)]))
const domainOf = (r: Operation) => features.find((f) => f.id === r.features[0])?.domain
function signature(name: string) {
  const id = typeIds.get(name)
  assert(id, name)
  return link(code(name), name.split('.')[0] + '.md#' + id)
}
const gapRows = read('.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
function gapScope(r: Operation) {
  return gapRows.find((c) => c[2] === r.features.join(',') && c[3] === r.operation && c[5] === '是')?.[4]
}
function proxy(r: Operation) {
  if (r.path.startsWith('{grantUrl}')) return '授权传输'
  const [path = ''] = r.path.split('?')
  const found = clients.proxies.filter((p) => p.accepts(path))
  const [route] = found
  assert(found.length === 1 && route && route.methods.includes(r.method), r.method + ' ' + path)
  return src('BFF', route.file)
}
const pages = new Map<string, string>()
const byRoute = new Map<string, string[]>()
const counts = new Map<string, number>()
// 仅按示例实际断言的操作判定。相同请求在其他入口复用时保留待验证。
const reads = new Map([
  ['ic.image.fetchImageProjects', '列出可用图片项目'],
  ['cy.editor.fetchEditorState', '打开当前工程及历史摘要'],
])
const exampleHit = (r: Operation) => probes.some((p) => matches(r, p))
function status(r: Operation) {
  if (gaps.includes(r)) {
    const scope = historical(r) && gapScope(r)
    return scope && scope !== '待真实联调' ? '边界' : '待验证'
  }
  if (r.kind !== 'api') return '边界'
  if (exampleHit(r) && reads.get(r.client) === r.operation) return '实际可用（离线读取）'
  return '待验证'
}

type MappedRoute = ReturnType<typeof generate>['report']['routes'][number] & { id: string }
type ProjectedOperation = ReturnType<typeof generate>['report']['operations'][number]

function evidenceText(r: Operation, hit: typeof trace) {
  const transport = [...new Set(hit.map((t) => t.via ?? 'fetch'))].join('、')
  const parts: string[] = []
  if (exampleHit(r)) parts.push('示例读回通过')
  if (transport) parts.push('合成探针 ' + transport)
  return parts.join(' · ') || '仅静态'
}

function historicalOrigin(old: string[] | undefined, oldLine: number | undefined) {
  const origin = old
    ? link('旧表 ' + old[0] + ' · ' + old[10], historyFile + '#L' + (Number(old[0]) + 1))
    : '无精确旧行'
  if (!oldLine) return origin
  return (
    origin +
    ' · ' +
    link('旧用例请求', historyFile.replace('matrix.tsv', 'requests-observed.tsv') + '#L' + oldLine)
  )
}

function rowTargets(r: Operation, old: string[] | undefined) {
  const oldLine = observed.get(key([old?.[0] ?? '', r.operation, r.method, r.path]))
  const projection = projected.get(key([r.client, r.method, r.path]))
  const route = projection?.route ? routes.get(projection.route) : undefined
  return { oldLine, projection, route }
}

function gapLines(r: Operation) {
  if (!gaps.includes(r)) return []
  const scope = gapScope(r)
  return scope
    ? [src('历史分类 · ' + scope, '.scratch/delivery/evidence/ENG-API-INTEGRATION/gaps.tsv'), '']
    : []
}

function clientLine(r: Operation) {
  const members = r.client.split('.')
  const factory = members.length === 4 ? signature(members.slice(0, 3).join('.')) + ' → ' : ''
  return factory + signature(r.client) + ' · ' + code(r.method + ' ' + r.path) + ' · ' + proxy(r)
}

function routeLines(
  r: Operation,
  route: MappedRoute,
  projection: ProjectedOperation | undefined,
  evidence: string,
) {
  const refs = byRoute.get(route.route) ?? []
  const id = ids.get(r)
  refs.push(link(String(id), domainOf(r) + '.md#' + id))
  byRoute.set(route.route, refs)
  assert(route.handler, route.route)
  assert(route.file, route.route)
  return [
    link(route.handler, 'routes.md#' + route.id) +
      ' · ' +
      (projection && 'handler' in projection ? '成功 DTO 已绑定' : '仅模板匹配') +
      ' · ' +
      evidence,
    '',
  ]
}

function sourceLines(r: Operation, old: string[] | undefined, oldLine: number | undefined) {
  const mediaLine = r.mediaLine ? ' L' + r.mediaLine : ''
  return [
    src('入口', r.entry) + mediaLine + ' · ' + src('用例', r.test) + ' · ' + historicalOrigin(old, oldLine),
    '',
  ]
}

function detailLines(r: Operation) {
  const lines: string[] = []
  const media = native.get(r)
  if (media) lines.push(src('原生消费 · 静态 L' + media.line, media.path + '#L' + media.line), '')
  const line = linked.get(r)?.clientAssertionLines[0]
  if (line) lines.push(src('关联断言 · 静态 L' + line, r.test + '#L' + line), '')
  if (r.reason) lines.push(r.reason, '')
  return lines
}

function describeRow(r: Operation) {
  const state = status(r)
  counts.set(state, (counts.get(state) ?? 0) + 1)
  const old = historical(r)
  const evidence = evidenceText(
    r,
    trace.filter((t) => matches(r, t)),
  )
  const { oldLine, projection, route } = rowTargets(r, old)
  const id = ids.get(r)
  const lines = [
    '### ' + id,
    '',
    '**' + r.operation + '** · ' + r.features.join(' / ') + ' · ' + state + ' · ' + r.kind,
    '',
    ...gapLines(r),
  ]
  if (r.client) {
    lines.push(clientLine(r), '')
    if (route) lines.push(...routeLines(r, route, projection, evidence))
    else lines.push('无直连匹配 · ' + evidence, '')
  }
  lines.push(...sourceLines(r, old, oldLine), ...detailLines(r))
  return lines.join('\n') + '\n'
}

let index = ''
for (const domain of domains) {
  const list = manifests[domain]
  assert(list)
  let page = heading(domain + ' 操作与签名')
  page +=
    src('源入口', base + domain + '.ts') +
    ' · ' +
    src('登记清单', base + 'coverage/' + domain + '.json') +
    ' · [客户端参数与返回](#signatures)\n\n'
  index += '## ' + link(domain, domain + '.md') + '\n\n' + table('编号 | 功能 | 操作数 | 命名空间')
  for (const f of features.filter((f) => f.domain === domain)) {
    const title = titles.get(f.id)
    assert(title, f.id)
    const subset = list.filter((r) => r.features.includes(f.id))
    index +=
      '| ' +
      link(f.id, domain + '.md#' + f.id.toLowerCase()) +
      ' | ' +
      cell(title) +
      ' | ' +
      subset.length +
      ' | ' +
      (f.groups.map(code).join('、') || '—') +
      ' |\n'
    page += '## ' + f.id + '\n\n' + title + '\n\n' + table('操作 | 状态 | 客户端或边界')
    for (const r of subset)
      page +=
        '| ' +
        link(cell(r.operation), '#' + ids.get(r)) +
        ' | ' +
        status(r) +
        ' | ' +
        (r.client ? signature(r.client) : r.kind) +
        ' |\n'
    page += '\n'
  }
  index += '\n'
  page += '## 操作明细\n\n' + list.map(describeRow).join('') + '## Signatures\n\n'
  for (const name of [...clients.types.keys()].sort()) {
    if (!name.startsWith(domain + '.')) continue
    const info = clients.types.get(name)
    assert(info)
    page +=
      '### ' +
      typeIds.get(name) +
      '\n\n' +
      src(code(name), info.file) +
      '\n\n\x60\x60\x60ts\n' +
      info.signature +
      '\n\x60\x60\x60\n\n'
  }
  pages.set(domain, page)
}
let backend = heading('挂载路由反查')
for (const r of routes.values()) {
  assert(r.handler, r.route)
  assert(r.file, r.route)
  backend +=
    '### ' +
    r.id +
    '\n\n' +
    code(r.route) +
    ' · ' +
    src(r.handler, r.file) +
    '\n\n' +
    (byRoute.get(r.route)?.join('、') ?? '未匹配直连模板') +
    ' · ' +
    (r.reason ?? '已绑定成功 DTO') +
    '\n\n'
}
pages.set('routes', backend)
const totals = [...counts].map(([label, n]) => label + ' ' + n).join('，')
const summary =
  features.length +
  ' 个功能，' +
  Object.keys(clients.catalog).length +
  ' 个命名空间，' +
  clients.types.size +
  ' 个可调用导出或工厂成员，' +
  rows.length +
  ' 条登记。' +
  totals +
  '。跨功能操作按登记行去重。\n\n'
pages.set('map', heading('功能地图') + summary + index)
for (const [name, content] of pages) {
  const path = 'docs/shared-api/' + name + '.md'
  const value = content.trimEnd() + '\n'
  if (mode === '--write') writeFileSync(path, value)
  else assert(read(path) === value, path + ' 已漂移')
}
console.log(summary, '旧表精确匹配', rows.filter(historical).length, '探针匹配', observedRows.length)
