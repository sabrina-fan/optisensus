import { dirname } from 'node:path/posix'
import type { SourceModule } from '../migration/policy.mts'

export function duplication(
  lines: Map<string, Set<number>>,
  fragments: { name: string; start: number; end: number }[],
) {
  const seen = new Set<string>()
  for (const { name, start, end } of fragments) {
    const changed = lines.get(name)
    if (changed) for (let i = start; i <= end; i++) if (changed.has(i)) seen.add(name + '#' + i)
  }
  const added = Array.from(lines.values()).reduce((n, set) => n + set.size, 0)
  return { added, repeated: seen.size, percent: added ? (100 * seen.size) / added : null }
}

export function coupling(files: string[], modules: SourceModule[]) {
  const local = new Set(files)
  const groups = new Map(
    files.map((f) => [dirname(f), { incoming: new Set<string>(), outgoing: new Set<string>() }]),
  )
  for (const { source, dependencies } of modules) {
    if (!local.has(source)) continue
    for (const { resolved } of dependencies) {
      const a = dirname(source),
        b = dirname(resolved)
      if (a === b || !local.has(resolved)) continue
      groups.get(a)?.outgoing.add(b)
      groups.get(b)?.incoming.add(a)
    }
  }
  return Array.from(groups, ([name, { incoming, outgoing }]) => {
    const count = incoming.size + outgoing.size
    return {
      name,
      incoming: [...incoming].sort(),
      outgoing: [...outgoing].sort(),
      instability: count ? outgoing.size / count : null,
    }
  }).sort((a, b) => b.outgoing.length + b.incoming.length - a.outgoing.length - a.incoming.length)
}

export function history(log: string, files: string[]) {
  const known = new Set(files)
  const counts = new Map<string, number>()
  const pairs = new Map<string, number>()
  const commits = log.split('\x1e').slice(1)
  for (const commit of commits) {
    const paths = commit
      .split('\n')
      .filter((x) => known.has(x))
      .sort()
    for (const file of paths) counts.set(file, (counts.get(file) ?? 0) + 1)
    if (paths.length > 15) continue
    for (const [i, file] of paths.entries())
      for (const other of paths.slice(i + 1)) {
        const key = file + ' ↔ ' + other
        pairs.set(key, (pairs.get(key) ?? 0) + 1)
      }
  }
  const rank = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 10)
  return { commits: commits.length, hotspots: rank(counts), pairs: rank(pairs).filter(([, n]) => n > 1) }
}

type Graph = ReturnType<typeof coupling>
function edges(graph: Graph) {
  return new Set(graph.flatMap((g) => g.outgoing.map((to) => g.name + ' → ' + to)))
}
export function compareGraphs(previous: Graph | undefined, current: Graph) {
  if (!previous) return null
  const old = edges(previous),
    now = edges(current)
  const counts = new Map(previous.map((g) => [g.name, g.outgoing.length]))
  const growth = current
    .map((g) => ({ name: g.name, before: counts.get(g.name) ?? 0, after: g.outgoing.length }))
    .filter((g) => g.after > g.before)
  return {
    added: [...now].filter((e) => !old.has(e)).sort(),
    removed: [...old].filter((e) => !now.has(e)).sort(),
    growth,
  }
}

export function localEdges(files: string[], modules: SourceModule[]) {
  const local = new Set(files)
  return new Set(
    modules
      .filter((m) => local.has(m.source))
      .flatMap((m) =>
        m.dependencies.filter((d) => local.has(d.resolved)).map((d) => m.source + ' → ' + d.resolved),
      ),
  )
}

// git diff --raw -z --patch --no-renames 按同一顺序提供原始文件名和补丁。
export function diffLines(diff: string) {
  const result = new Map<string, Set<number>>()
  if (!diff) return result
  const split = diff.indexOf('\0\0')
  const paths = diff
    .slice(0, split)
    .split('\0')
    .filter((_, i) => i % 2 === 1)
  const patches = diff
    .slice(split + 2)
    .split(/^diff --git /m)
    .slice(1)
  if (split < 0 || paths.length !== patches.length) throw new Error('无法对应 Git 文件与补丁')
  for (const [i, patch] of patches.entries()) {
    const lines = new Set<number>()
    for (const m of patch.matchAll(/^@@ -[\d,]+ \+(\d+)(?:,(\d+))? @@/gm)) {
      for (let j = 0; j < Number(m[2] ?? 1); j++) lines.add(Number(m[1]) + j)
    }
    result.set(paths[i]!, lines)
  }
  return result
}
