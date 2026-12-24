import { WorkflowError, type WorkflowStepDefinition } from './types.ts'

export type GraphNode = {
  readonly stepId: string
  readonly dependsOn: readonly string[]
}

function cyclePath(steps: readonly WorkflowStepDefinition[], remaining: readonly string[]): string[] {
  const remainingSet = new Set(remaining)
  const deps = new Map(steps.map((step) => [step.id, step.dependsOn.filter((dep) => remainingSet.has(dep))]))
  const seen = new Map<string, number>()
  const path: string[] = []
  let current = remaining[0] ?? ''
  while (current.length > 0 && !seen.has(current)) {
    seen.set(current, path.length)
    path.push(current)
    const next = deps.get(current)?.[0]
    if (next === undefined) return path
    current = next
  }
  const start = seen.get(current)
  return start === undefined ? path : [...path.slice(start), current]
}

type Graph = {
  readonly indegree: Map<string, number>
  readonly next: Map<string, string[]>
}

function buildGraph(steps: readonly WorkflowStepDefinition[]): Graph {
  const indegree = new Map(steps.map((step) => [step.id, 0]))
  const next = new Map(steps.map((step) => [step.id, [] as string[]]))
  for (const step of steps) {
    for (const dep of step.dependsOn) {
      indegree.set(step.id, (indegree.get(step.id) ?? 0) + 1)
      next.get(dep)?.push(step.id)
    }
  }
  return { indegree, next }
}

function drainQueue(queue: string[], graph: Graph): string[] {
  const order: string[] = []
  while (queue.length > 0) {
    const id = queue.shift()
    if (id === undefined) break
    order.push(id)
    for (const child of graph.next.get(id) ?? []) {
      const value = (graph.indegree.get(child) ?? 1) - 1
      graph.indegree.set(child, value)
      if (value === 0) queue.push(child)
    }
  }
  return order
}

export function topologicalOrder(steps: readonly WorkflowStepDefinition[]): {
  order: string[]
  cycle: string[] | null
} {
  const graph = buildGraph(steps)
  const roots = steps.filter((step) => graph.indegree.get(step.id) === 0)
  const order = drainQueue(
    roots.map((step) => step.id),
    graph,
  )
  if (order.length === steps.length) return { order, cycle: null }
  const sorted = new Set(order)
  const remaining = steps.filter((step) => !sorted.has(step.id)).map((step) => step.id)
  return { order, cycle: cyclePath(steps, remaining) }
}

export function requireAcyclic(definition: { readonly steps: readonly WorkflowStepDefinition[] }): string[] {
  const result = topologicalOrder(definition.steps)
  if (result.cycle !== null) {
    throw new WorkflowError('WORKFLOW_CYCLE', `工作流存在循环依赖：${result.cycle.join(' -> ')}`)
  }
  return result.order
}

export function dependentIds(nodes: readonly GraphNode[], roots: readonly string[]): Set<string> {
  const rootSet = new Set(roots)
  const affected = new Set<string>()
  let changed = true
  while (changed) {
    changed = false
    for (const node of nodes) {
      if (affected.has(node.stepId)) continue
      if (node.dependsOn.some((dep) => rootSet.has(dep) || affected.has(dep))) {
        affected.add(node.stepId)
        changed = true
      }
    }
  }
  return affected
}
