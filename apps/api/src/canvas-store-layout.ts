import { parseCanvasDocument } from './canvas/document.ts'
import type { CanvasLayout, CanvasDocument, CanvasProjectSummary } from './canvas/types.ts'

function fits(x: number, y: number, w: number, h: number) {
  return x >= 0 && y >= 0 && w >= 1 && h >= 1 && x + w <= 1600 && y + h <= 1000
}

function normalize({ nodes, edges }: CanvasDocument): CanvasLayout | undefined {
  if (!nodes.length) return
  const left = Math.min(...nodes.map((n) => n.position.x))
  const top = Math.min(...nodes.map((n) => n.position.y))
  const width = Math.max(...nodes.map((n) => n.position.x + n.width)) - left
  const height = Math.max(...nodes.map((n) => n.position.y + n.height)) - top
  const scale = Math.min(1600 / width, 1000 / height)
  if (!(scale > 0 && Number.isFinite(scale) && width > 0 && height > 0)) return
  const offsetX = (1600 - width * scale) / 2
  const offsetY = (1000 - height * scale) / 2
  const rects: CanvasLayout['nodes'] = []
  const indices = new Map<string, number>()
  for (const node of nodes) {
    const x = Math.round(offsetX + (node.position.x - left) * scale)
    const y = Math.round(offsetY + (node.position.y - top) * scale)
    const w = Math.round(offsetX + (node.position.x - left + node.width) * scale) - x
    const h = Math.round(offsetY + (node.position.y - top + node.height) * scale) - y
    if (!fits(x, y, w, h)) return
    indices.set(node.id, rects.length)
    rects.push([x, y, w, h])
  }
  return { nodes: rects, edges: edges.map((e) => [indices.get(e.fromNodeId)!, indices.get(e.toNodeId)!]) }
}

function projectLayout(raw: unknown) {
  if (typeof raw !== 'object' || raw === null || !('nodes' in raw) || !('edges' in raw)) return
  if (!Array.isArray(raw.nodes) || raw.nodes.length > 64) return
  if (!Array.isArray(raw.edges) || raw.edges.length > 96) return
  try {
    return normalize(parseCanvasDocument(raw))
  } catch {
    // 单条历史文档无法打开时不泄露正文，也不影响其余目录。
    return undefined
  }
}

export function layoutSummaries(rows: { summary: CanvasProjectSummary; document: unknown }[]) {
  // 仅投影最近的活跃版本，保持目录的原始顺序，不另查详情。
  const recent = rows
    .filter(({ summary }) => summary.status === 'active' && summary.deletedAt === null)
    .sort((a, b) => b.summary.updatedAt.localeCompare(a.summary.updatedAt))
    .slice(0, 24)
  const layouts = new Map(recent.map((row) => [row, projectLayout(row.document)]))
  return rows.map((row) => {
    const layout = layouts.get(row)
    return layout ? { ...row.summary, layout } : row.summary
  })
}
