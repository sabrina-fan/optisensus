import type { SourceModule } from '../migration/policy.mts'

export function reverse(graph: SourceModule[]) {
  const callers = new Map<string, Set<string>>()
  for (const { source, dependencies } of graph)
    for (const { resolved } of dependencies) {
      const set = callers.get(resolved) ?? new Set<string>()
      set.add(source)
      callers.set(resolved, set)
    }
  return callers
}
export function affected(files: string[], graph: SourceModule[], registry: Record<string, string[]>) {
  const callers = reverse(graph)
  const known = new Set(Object.values(registry).flat())
  const tasks = new Set<string>()
  for (const file of files) {
    const closure = new Set([file])
    for (const node of closure) for (const parent of callers.get(node) ?? []) closure.add(parent)
    const hits = Object.entries(registry).filter(([, paths]) => paths.some((p) => closure.has(p)))
    if (!hits.length || [...closure].some((node) => !callers.has(node) && !known.has(node))) return null
    for (const [key] of hits) tasks.add(key)
  }
  return [...tasks].sort()
}
