// 一个功能的入口和调用方可能分属不同文件，须按功能聚合后再找回路。
export function cycleEdges<T extends { from: string; to: string }>(edges: T[]) {
  const outgoing = new Map<string, Set<string>>()
  for (const { from, to } of edges) {
    const targets = outgoing.get(from) ?? new Set<string>()
    targets.add(to)
    outgoing.set(from, targets)
  }
  function reaches(start: string, goal: string) {
    const pending = new Set([start])
    for (const node of pending) {
      if (node === goal) return true
      outgoing.get(node)?.forEach((next) => pending.add(next))
    }
    return false
  }
  return edges.filter(({ from, to }) => from !== to && reaches(to, from))
}
