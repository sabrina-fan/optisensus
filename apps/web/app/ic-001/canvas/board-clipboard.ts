import { useRef, type ClipboardEvent } from 'react'
import { directorWriter } from '../../ic-005/director-lab/director-draft.ts'
import { copyMetadata } from './board-copy.ts'
import { bounds, type Snapshot, type Graph } from './board-model.ts'
import type { Board } from './use-board.ts'

const format = 'application/x-optisensus-board-selection'
function editable(event: ClipboardEvent) {
  return (
    event.target instanceof Element &&
    !!event.target.closest('input,textarea,select,[contenteditable],[data-panel]')
  )
}
function selected(board: Board) {
  const { nodes, edges, selection } = board.current
  const ids = new Set(selection)
  for (const node of nodes) if (ids.has(String(node.metadata.groupId))) ids.add(node.id)
  if (board.pendingImports.some((i) => ids.has(i.nodeId))) {
    board.report('请先保存新插入的素材')
    return
  }
  return structuredClone({
    nodes: nodes.filter((n) => ids.has(n.id)),
    edges: edges.filter((e) => ids.has(e.fromNodeId) && ids.has(e.toNodeId)),
  })
}

function place(b: Board, graph: Graph, index: number): Snapshot {
  const { x, y, k } = b.view
  const size = b.size()
  const box = bounds(graph.nodes)
  const delta = (index % 6) * 26
  const dx = (size.x / 2 - x + delta) / k - (box.left + box.right) / 2
  const dy = (size.y / 2 - y + delta) / k - (box.top + box.bottom) / 2
  const ids = new Map<string, string>(graph.nodes.map((n) => [n.id, crypto.randomUUID()]))
  const nodes = graph.nodes.map((n) => ({
    ...n,
    id: ids.get(n.id)!,
    position: { x: n.position.x + dx, y: n.position.y + dy },
    metadata: copyMetadata(n, ids),
  }))
  const edges = graph.edges.map((e) => ({
    ...e,
    id: crypto.randomUUID(),
    fromNodeId: ids.get(e.fromNodeId)!,
    toNodeId: ids.get(e.toNodeId)!,
  }))
  return {
    nodes: [...b.current.nodes, ...nodes],
    edges: [...b.current.edges, ...edges],
    selection: [...ids.values()],
  }
}
type Clip = { token: string; graph: Graph; owner: Promise<string | null>; index: number }
function writer(workspace: string) {
  return directorWriter(workspace).catch(() => null)
}
export function useBoardClipboard(b: Board, workspace: string) {
  const active = useRef<Clip | null>(null)
  const latest = useRef(b)
  latest.current = b
  const queue = useRef(Promise.resolve())
  function copy(e: ClipboardEvent) {
    if (editable(e) || b.locked || !b.current.selection.length) return
    const graph = selected(b)
    if (!graph?.nodes.length) return
    const token = crypto.randomUUID()
    active.current = { token, graph, owner: writer(workspace), index: 0 }
    e.clipboardData.setData(format, token)
    e.preventDefault()
    b.report('已复制 ' + graph.nodes.length + ' 个节点')
  }
  async function insert(clip: Clip) {
    const owner = await clip.owner
    const current = await writer(workspace)
    const board = latest.current
    if (clip !== active.current || board.locked || !board.surface.current) return
    if (!owner || owner !== current) {
      active.current = null
      board.report('账号或写入权限已变化，无法粘贴')
      return
    }
    board.commit(place(board, clip.graph, clip.index++))
    board.report('已粘贴 ' + clip.graph.nodes.length + ' 个节点')
  }
  function paste(e: ClipboardEvent) {
    if (editable(e) || b.locked) return true
    const token = e.clipboardData.getData(format)
    if (!token) return false
    e.preventDefault()
    const clip = active.current
    if (clip?.token === token) queue.current = queue.current.then(() => insert(clip))
    else b.report('仅可在复制时的画布中粘贴')
    return true
  }
  return { copy, paste }
}
