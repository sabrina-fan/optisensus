import { dirname } from 'node:path/posix'
import { readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import type { SourceModule } from '../migration/policy.mts'

type Issue = { file: string; code: string; message: string }
export function newDebt(current: Issue[], baseline: Issue[]) {
  const remaining = [...baseline]
  return current.filter((i) => {
    const index = remaining.findIndex(
      (b) => b.file === i.file && b.code === i.code && b.message === i.message,
    )
    if (index === -1) return true
    remaining.splice(index, 1)
    return false
  })
}

function directory(name: string, files: string[], edges: Map<string, Set<string>>) {
  const unseen = new Set(files)
  let components = 0
  for (const file of unseen) {
    components++
    const queue = new Set([file])
    for (const f of queue) {
      unseen.delete(f)
      for (const target of edges.get(f) ?? []) if (unseen.has(target)) queue.add(target)
    }
  }
  const shared = /(^|\/)(shared|common|utils|packages|platform)(\/|$)/.test(name)
  return { name, files: files.length, components, warning: shared && (files.length > 20 || components > 5) }
}
export function cohesion(files: string[], graph: SourceModule[]) {
  const edges = new Map(files.map((f) => [f, new Set<string>()]))
  for (const { source, dependencies } of graph)
    for (const { resolved } of dependencies) {
      edges.get(source)?.add(resolved)
      edges.get(resolved)?.add(source)
    }
  const groups = new Map<string, string[]>()
  for (const f of files) {
    const name = dirname(f)
    const group = groups.get(name) ?? []
    group.push(f)
    groups.set(name, group)
  }
  return Array.from(groups, ([name, items]) => directory(name, items, edges))
}

type Point = { at: string; commit: string; issues: number; edges: number; percent: number }
export function recordTrend(path: string, point: Point) {
  const previous: Point[] = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
  const series = [...previous.slice(-29), point]
  const tmp = path + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify(series))
  renameSync(tmp, path)
  return series
}

export function timing(samples: number[], limit: number, previous?: number) {
  const sorted = [...samples].sort((a, b) => a - b)
  const median = sorted[Math.floor(samples.length / 2)]!
  return {
    median,
    min: sorted[0],
    max: sorted.at(-1),
    limit,
    over: median >= limit,
    regressed: previous !== undefined && median > previous * 1.2 && median > previous + 50,
  }
}
