import { isDeepStrictEqual } from 'node:util'
import { runAdapter, useCompiledApi } from '../adapter.mts'
import { insertTextAtCenter } from '../../../apps/web/app/ic-002/canvas-lab/editing.ts'
import { initialCanvasLabDocument } from '../../../apps/web/app/ic-002/canvas-lab/document.ts'
import { boundsFromPoints, nodesInBounds } from '../../../apps/web/app/ic-002/canvas-lab/geometry.ts'
import { createGroupFromSelection } from '../../../apps/web/app/ic-002/canvas-lab/grouping.ts'
import {
  recordHistory,
  emptyHistory,
  snapshotOf,
  undoHistory,
  redoHistory,
} from '../../../apps/web/app/ic-002/canvas-lab/history.ts'
import {
  serializeCanvasLabDocument,
  parsePersistedCanvasLabDocument,
} from '../../../apps/web/app/ic-002/canvas-lab/persistence.ts'
import {
  panViewport,
  screenToWorld,
  zoomViewportAt,
} from '../../../apps/web/app/ic-002/canvas-lab/viewport.ts'
import type { Point, CanvasLabSnapshot } from '../../../apps/web/app/ic-002/canvas-lab/model.ts'
type Input = { pan: Point; anchor: Point; scale: number; start: Point; end: Point }
function members(doc: CanvasLabSnapshot, id: string) {
  return doc.nodes.filter((n) => n.metadata.groupId === id).map((n) => n.id)
}
useCompiledApi()
const { CanvasError, createEmptyCanvasDocument, parseCanvasDocument } =
  await import('../../../apps/api/src/canvas/index.ts')
const { createClipboardSnapshot, parseClipboardSnapshotPayload } =
  await import('../../../apps/api/src/canvas-clipboard-snapshot.ts')
const { pasteClipboardSnapshot } = await import('../../../apps/api/src/canvas-clipboard-paste.ts')

function linkedNodes() {
  const ids = ['A', 'B', 'C', 'D']
  const nodes = ids.map((id, index) => ({
    id,
    title: id,
    type: index % 2 ? 'image' : 'config',
    position: { x: 200 * index, y: 0 },
    width: 180,
    height: 100,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {
      ...(index % 2 ? { prompt: '新稿 ' + id } : { prompt: '旧稿 ' + id, composerContent: '新稿 ' + id }),
      status: 'running',
      taskId: 'task-' + id,
    },
  }))
  const edges = ids.slice(1).map((toNodeId, index) => ({
    id: 'edge-' + index,
    fromNodeId: ids[index],
    toNodeId,
    fromPortId: 'out',
    toPortId: 'in',
  }))
  return parseCanvasDocument({ ...createEmptyCanvasDocument(), nodes, edges })
}

function copyAcross(selection: string[]) {
  const source = linkedNodes()
  const before = structuredClone(source)
  try {
    const payload = createClipboardSnapshot(source, selection)
    const snapshot = parseClipboardSnapshotPayload(JSON.parse(JSON.stringify(payload)))
    const { document } = pasteClipboardSnapshot({
      snapshot,
      target: createEmptyCanvasDocument(),
      viewport: { x: 0, y: 0, k: 2, width: 1200, height: 800 },
      resolved: new Map(),
    })
    const { nodes, edges } = parseCanvasDocument(JSON.parse(JSON.stringify(document)))
    const ids = nodes.map((node) => node.id)
    const originals = new Set([...before.nodes, ...before.edges].map((item) => item.id))
    const copies = [...ids, ...edges.map((edge) => edge.id)]
    return {
      nodes: nodes.map(({ title, position, metadata }) => [
        title,
        position.x,
        position.y,
        metadata.prompt,
        metadata.status,
      ]),
      edges: edges.map((edge) => [ids.indexOf(edge.fromNodeId), ids.indexOf(edge.toNodeId)]),
      freshIds: new Set(copies).size === copies.length && copies.every((id) => !originals.has(id)),
      taskCopied: [...snapshot.nodes, ...nodes].some((node) => Object.hasOwn(node.metadata, 'taskId')),
      sourceUnchanged: isDeepStrictEqual(source, before),
    }
  } catch (error) {
    if (!(error instanceof CanvasError)) throw error
    return { error: error.code, sourceUnchanged: isDeepStrictEqual(source, before) }
  }
}

await runAdapter((input: Input | { pasteText: string } | { copy: string[] }) => {
  if ('copy' in input) return copyAcross(input.copy)
  if ('pasteText' in input) {
    const text = input.pasteText
    const original = initialCanvasLabDocument()
    const pasted = insertTextAtCenter(original, text, { x: 320, y: 180 })
    if (!pasted) throw Error('粘贴失败')
    const history = recordHistory(emptyHistory<CanvasLabSnapshot>(), snapshotOf(original))
    const undo = undoHistory(history, snapshotOf(pasted.document))
    if (!undo.ok) throw Error('无法撤销')
    const redo = redoHistory(undo.state, undo.snapshot)
    if (!redo.ok) throw Error('无法重做')
    return [original, pasted.document, undo.snapshot, redo.snapshot].map((doc) => doc.nodes.length)
  }
  const doc = initialCanvasLabDocument()
  const viewport = zoomViewportAt(panViewport(doc.viewport, input.pan), input.anchor, input.scale)
  doc.viewport = viewport
  const bounds = boundsFromPoints(screenToWorld(viewport, input.start), screenToWorld(viewport, input.end))
  const selected = nodesInBounds(doc.nodes, bounds)
  const result = createGroupFromSelection(doc, new Set(selected))
  if (!result.ok) return { viewport, selected, ok: false, count: doc.nodes.length }
  const history = recordHistory(emptyHistory<CanvasLabSnapshot>(), snapshotOf(doc))
  const undo = undoHistory(history, snapshotOf(result.document))
  if (!undo.ok) throw new Error('分组无法撤销')
  const redo = redoHistory(undo.state, undo.snapshot)
  if (!redo.ok) throw new Error('分组无法重做')
  const restored = parsePersistedCanvasLabDocument(serializeCanvasLabDocument({ ...doc, ...redo.snapshot }))
  if (!restored) throw new Error('无法重载')
  return {
    viewport: restored.viewport,
    selected,
    ok: result.ok,
    counts: [doc, result.document, undo.snapshot, redo.snapshot].map((d) => d.nodes.length),
    undoMembers: members(undo.snapshot, result.group.id),
    restored: members(restored, result.group.id),
  }
})
