import { ImageScope } from './BoardPng.tsx'
import {
  clipboardToken,
  copySelection,
  pasteSelection,
} from '../../../lib/ic/canvas/canvas-clipboard-client.ts'
import { useContext, useRef, type ClipboardEvent, type ContextType, type RefObject } from 'react'
import { directorWriter } from '../../ic-005/director-lab/director-draft.ts'
import { copyMetadata } from './board-copy.ts'
import { bounds, type Snapshot, type Graph } from './board-model.ts'
import type { Board } from './use-board.ts'

const format = 'text/plain'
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
function pasteMessage(count: number, pending: boolean) {
  return '已粘贴 ' + count + ' 个节点' + (pending ? '，请重新选择失效素材' : '')
}
async function pasteRemote(
  token: string,
  workspace: string,
  scope: NonNullable<ContextType<typeof ImageScope>>,
  latest: RefObject<Board>,
) {
  const board = latest.current
  if (board.dirty || scope.editing) throw Error('请先保存当前画布的修改，再粘贴')
  const owner = await writer(workspace)
  async function authorize() {
    if (!owner || owner !== (await writer(workspace))) throw Error('账号或写入权限已变化，无法粘贴')
  }
  if (!owner) throw Error('账号或写入权限已变化，无法粘贴')
  if (!board.surface.current || latest.current.locked || latest.current.dirty) return
  const { x: width, y: height } = board.size()
  const { canvas, ids, pending } = await pasteSelection(workspace, scope.canvas, token, {
    ...board.view,
    width,
    height,
  })
  await authorize()
  if (!board.surface.current) return
  if (latest.current.dirty || latest.current.locked) throw Error('粘贴已保存，当前编辑有变化，请刷新核对')
  board.inherit(canvas.document, ids, authorize, true)
  const { collection } = scope.state
  collection.applyCanvas(canvas)
  collection.mergeSummary(canvas)
  collection.setActionState({
    state: 'success',
    message: pasteMessage(ids.length, pending),
  })
}
export function useBoardClipboard(b: Board, workspace: string) {
  const scope = useContext(ImageScope)!
  const active = useRef<Clip | null>(null)
  const latest = useRef(b)
  latest.current = b
  const queue = useRef(Promise.resolve())
  function copy(e: ClipboardEvent) {
    if (editable(e) || b.locked || !b.current.selection.length) return
    const graph = selected(b)
    if (!graph?.nodes.length) return
    e.preventDefault()
    const clip = { token: 'local_' + crypto.randomUUID(), graph, owner: writer(workspace), index: 0 }
    active.current = clip
    e.clipboardData.setData(format, clip.token)
    if (b.dirty) {
      b.report('已复制 ' + graph.nodes.length + ' 个节点，跨画布复制请先保存')
      return
    }
    b.report('正在复制…')
    const result = copySelection(workspace, scope.canvas, b.current.selection)
    void publish(result)
      .then((token) => {
        if (active.current !== clip) return
        clip.token = token
        b.report('已复制 ' + graph.nodes.length + ' 个节点')
      })
      .catch((error) => {
        if (active.current === clip) b.report(error instanceof Error ? error.message : '复制失败，请重试')
      })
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
    if (!clipboardToken.test(token) && !/^local_[a-f0-9-]{36}$/u.test(token)) return false
    e.preventDefault()
    const clip = active.current
    if (clip?.token === token) queue.current = queue.current.then(() => insert(clip))
    else if (clipboardToken.test(token))
      queue.current = queue.current
        .then(() => pasteRemote(token, workspace, scope, latest))
        .catch((error) => b.report(error instanceof Error ? error.message : '粘贴失败'))
    else b.report('请先保存源画布并重新复制')
    return true
  }
  return { copy, paste }
}
async function publish(result: Promise<string>) {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const blob = result.then((token) => new Blob([token], { type: format }))
    try {
      await navigator.clipboard.write([new ClipboardItem({ [format]: blob })])
      return await result
    } catch {
      await blob
    }
  }
  const token = await result
  await navigator.clipboard.writeText(token)
  return token
}
