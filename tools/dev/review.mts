import { run } from '../migration/contracts.mts'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path/posix'
import { reverse } from './impact.mts'
import { policyViolations, type SourceModule } from '../migration/policy.mts'

export function dependencyMatrix(files: string[], graph: SourceModule[]) {
  const local = new Set(files)
  const cells = new Map<string, { from: string; to: string; count: number }>()
  for (const { source, dependencies } of graph) {
    if (!local.has(source)) continue
    const from = dirname(source)
    for (const target of new Set(dependencies.map((d) => d.resolved))) {
      const to = dirname(target)
      if (to === from || !local.has(target)) continue
      const key = JSON.stringify([from, to])
      const cell = cells.get(key) ?? { from, to, count: 0 }
      cell.count++
      cells.set(key, cell)
    }
  }
  return [...cells.values()]
}
export function removalImpact(
  files: string[],
  graph: SourceModule[],
  directory: string,
  callers = reverse(graph),
) {
  const local = new Set(files)
  const lost = new Set(files.filter((f) => dirname(f) === directory))
  const direct = new Set<string>()
  const all = new Set<string>()
  function collect(file: string, target: Set<string>) {
    for (const parent of callers.get(file) ?? [])
      if (local.has(parent) && !lost.has(parent)) target.add(parent)
  }
  for (const file of lost) collect(file, direct)
  for (const file of direct) all.add(file)
  for (const file of all) collect(file, all)
  return { direct: [...direct].sort(), indirect: [...all].filter((f) => !direct.has(f)).sort() }
}

export function exceptions(graph: SourceModule[], current: string[], prior: string[] | null) {
  const unique = [...new Set(current)]
  const count = (rules: string[]) =>
    policyViolations(graph, rules).filter((v) => v.rule.name === 'feature-allowlist').length
  const n = unique.length ? count(unique) : 0
  const used = unique.filter((rule) => count(unique.filter((r) => r !== rule)) > n)
  return {
    used,
    unused: unique.filter((r) => !used.includes(r)),
    added: prior ? unique.filter((r) => !prior.includes(r)) : null,
    removed: prior ? prior.filter((r) => !unique.includes(r)) : null,
    duplicates: current.length - unique.length,
  }
}

export function reviewGraph(files: string[], graph: SourceModule[], base: string, deep: boolean) {
  const path = 'tools/migration/allowed.json'
  const current: string[] = JSON.parse(readFileSync(path, 'utf8'))
  const prior = previousRules(base, path)
  const matrix = dependencyMatrix(files, graph)
  const callers = reverse(graph)
  const targets = deep ? [...new Set(files.map((f) => dirname(f)))] : []
  const removal = targets.map((directory) => ({
    directory,
    ...removalImpact(files, graph, directory, callers),
  }))
  return { matrix, removal, exceptions: exceptions(graph, current, prior) }
}
function previousRules(base: string, path: string): string[] | null {
  if (!base) return null
  try {
    return JSON.parse(run('git', ['show', base + ':' + path])) as string[]
  } catch {
    return null
  }
}

// 历史只提供前十个热点，未列入的文件不推断修改次数。
export function candidates(files: string[], graph: SourceModule[], hotspots: [string, number][]) {
  const local = new Set(files)
  const incoming = reverse(graph)
  const recent = new Map(hotspots)
  return files
    .map((file) => {
      const callers = [...(incoming.get(file) ?? [])]
        .filter((f) => local.has(f) && dirname(f) !== dirname(file))
        .sort()
      return { file, changes: recent.get(file) ?? null, callers }
    })
    .filter((x) => x.callers.length)
    .sort((a, b) => (b.changes ?? 0) - (a.changes ?? 0) || b.callers.length - a.callers.length)
}
