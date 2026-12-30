import { readFileSync } from 'node:fs'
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

// 在暂存快照内选择本次可能失效的登记和发布检查。
export function stagedSuites(changed: string[]) {
  const both = changed.some((file) =>
    [
      'tools/dev/quality.mts',
      'tools/dev/impact.mts',
      'package.json',
      'pnpm-lock.yaml',
      'vitest.config.mts',
    ].includes(file),
  )
  const release = changed.some((file) => /^tools\/dev\/release(?:[.-]|$)/.test(file))
  const index = changed.some(
    (file) =>
      /^tools\/dev\/(?:defect-index|defects|feature-actions|compare)\./.test(file) ||
      [
        'docs/baseline/three-way-parity.md',
        '.scratch/delivery/evidence/QA-PARITY.md',
        'apps/web/test/support/field-replay.mts',
      ].includes(file),
  )
  const suites: string[] = []
  if (both || index || touchesRegression(changed)) suites.push('tools/dev/defect-index.test.mts')
  if (both || release) suites.push('tools/dev/release-evidence.test.mts')
  return suites
}

function touchesRegression(changed: string[]) {
  if (!changed.some((path) => /\.[cm]?[jt]sx?$/.test(path))) return false
  const entries = JSON.parse(readFileSync('tools/dev/defects.json', 'utf8')) as { test?: string }[]
  const paths = new Set(changed)
  return entries.some((entry) => entry.test && paths.has(entry.test))
}
