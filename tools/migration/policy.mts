import { cycleEdges } from './cycles.mts'
// 对 dependency-cruiser 已解析的导入图逐层检查，包含本地转发模块。
export type SourceModule = {
  source: string
  dependencies: { module: string; resolved: string; couldNotResolve?: boolean }[]
}
const feature = /(?:^|\/)modules\/(infinite-canvas|cy-studio|jimeng)\/([^/]+)\/(.+)$/i
const service = /^(?:@nestjs\/|@prisma\/|prisma$|pg$|bullmq$|ioredis$|redis$|server-only$)/
const models =
  /^(?:openai|@anthropic-ai\/sdk|@alicloud\/dashscope[^/]*|dashscope|@volcengine\/ark[^/]*|@ai-sdk\/[^/]+)(?:\/|$)/
const publicPath = /^(?:web|contracts|api)(?:\/index)?(?:\.[cm]?[jt]sx?)?$/i
const owner = (path: string) => feature.exec(path)?.slice(1, 3).join('/').toLowerCase()

function indirect(from: string, target: string) {
  if (/(^|\/)(platform|engines|packages)\//i.test(from) && /(^|\/)modules\//i.test(target))
    return 'shared-indirect'
  const a = owner(from),
    b = owner(target)
  if (a && b && a.split('/')[0] !== b.split('/')[0]) return 'workbench-indirect'
  return undefined
}

function privateEntry(from: string, target: string) {
  const b = owner(target)
  return b && owner(from) !== b && !publicPath.test(feature.exec(target)?.[3] ?? '')
}

function layer(from: string, target: string, specifier: string) {
  const framework = service.test(specifier) || /^react(?:-dom)?(\/|$)/.test(specifier)
  const outer = /\/(infrastructure|presentation|workers|web)\//i.test('/' + target)
  if (/(^|\/)domain\//i.test(from) && (framework || outer || /\/application\//i.test('/' + target)))
    return 'domain-pure'
  if (/(^|\/)application\//i.test(from) && (framework || outer)) return 'application-independent'
  return undefined
}

const webTooling =
  /(^|\/)apps\/[^/]+\/(?:(?:app\/api|scripts|test|e2e)(\/|$)|[^/]+\.config\.[cm]?[jt]s$|(?:next-env|global)\.d\.[cm]?ts$)/i
const packaged = /(^|\/)node_modules\//

function unsafeWeb(from: string, target: string, specifier: string) {
  const browser = /(^|\/)(web|packages\/ui)\//i.test(from) && !webTooling.test(from)
  return (
    browser &&
    (service.test(specifier) ||
      /^(node:)?(fs|child_process|net|tls)(\/|$)/.test(specifier) ||
      (!packaged.test(target) && /\/(api|workers|infrastructure|secrets|server)\//i.test('/' + target)))
  )
}

function forbidden(from: string, target: string, specifier: string, direct: boolean) {
  if (/(^|\/)(modules|platform|packages|engines)\//i.test(from) && /(^|\/)apps\//i.test(target))
    return 'no-app-import'
  if (direct && privateEntry(from, target)) return 'public-entry'
  if (/(^|\/)(modules|apps|engines|platform|packages)(\/|$)/i.test(from) && models.test(specifier))
    return 'model-gateway'
  if (unsafeWeb(from, target, specifier)) return 'web-safe'
  return (direct ? undefined : indirect(from, target)) ?? layer(from, target, specifier)
}

function unauthorized(source: string, current: string, target: string, allowed: readonly string[]) {
  const a = owner(source),
    b = owner(target)
  return a && b && a !== b && (!owner(current) || owner(current) === a) && !allowed.includes(a + ' -> ' + b)
}
function edgeRule(
  source: string,
  current: string,
  edge: SourceModule['dependencies'][number],
  allowed: readonly string[],
) {
  return (
    forbidden(source, edge.resolved, edge.module, current === source) ??
    (unauthorized(source, current, edge.resolved, allowed) ? 'feature-allowlist' : undefined)
  )
}
export function policyViolations(modules: SourceModule[], allowed: readonly string[] = []) {
  const graph = new Map(
    modules.filter((m) => !m.source.includes('node_modules/')).map((m) => [m.source, m.dependencies]),
  )
  const violations: { from: string; to: string; via?: string; rule: { name: string; severity: string } }[] =
    structure(modules)
  for (const { source } of modules) {
    if (source.includes('node_modules/')) continue
    const walk = /(^|\/)(modules|apps|platform|packages|engines|domain|application|web)\//i.test(source)
    const queue = new Set([source])
    for (const current of queue) {
      for (const edge of graph.get(current) ?? []) {
        const name = edgeRule(source, current, edge, allowed)
        if (name)
          violations.push({
            from: source,
            via: current,
            to: edge.resolved,
            rule: { name, severity: 'error' },
          })
        if (walk && graph.has(edge.resolved)) queue.add(edge.resolved)
      }
    }
  }
  return violations
}

function unresolved(source: string, edge: SourceModule['dependencies'][number]) {
  if (!edge.couldNotResolve) return false
  // 原始快照和中台的禁用路径由专用规则单独报告。
  if (/(^|[\\/])(references|tc-agent-runtime)([\\/]|$)/i.test(edge.module)) return false
  // codemod 的 TSX 类型入口由 TS 7 校验。
  return !(source === 'tools/migration/imports.ts' && edge.module === 'codemod/ast-grep/langs/tsx')
}

function unknownWorkbench(source: string) {
  const wb = /(?:^|\/)modules\/([^/]+)/.exec(source)?.[1]
  return wb !== undefined && !['cy-studio', 'infinite-canvas', 'jimeng'].includes(wb)
}

function structure(modules: SourceModule[]) {
  const errors = []
  const edges = []
  for (const { source, dependencies } of modules) {
    if (source.includes('node_modules/')) continue
    if (unknownWorkbench(source))
      errors.push({ from: source, to: source, rule: { name: 'unknown-workbench', severity: 'error' } })
    const from = owner(source)
    for (const edge of dependencies) {
      if (unresolved(source, edge))
        errors.push({ from: source, to: edge.module, rule: { name: 'unresolved-import', severity: 'error' } })
      const to = owner(edge.resolved)
      if (from && to) edges.push({ from, to, source, target: edge.resolved })
    }
  }
  for (const { source, target } of cycleEdges(edges))
    errors.push({ from: source, to: target, rule: { name: 'module-cycle', severity: 'error' } })
  return errors
}
