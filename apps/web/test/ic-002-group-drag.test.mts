import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialCanvasLabDocument } from '../app/ic-002/canvas-lab/document.ts'
import { applyNodeMove, finishNodeMove } from '../app/ic-002/canvas-lab/editing.ts'
import {
  createGroupFromSelection,
  expandDragIds,
  findGroupDropTarget,
} from '../app/ic-002/canvas-lab/grouping.ts'
import {
  emptyHistory,
  recordHistory,
  redoHistory,
  snapshotOf,
  undoHistory,
} from '../app/ic-002/canvas-lab/history.ts'
import { isPointInBounds, nodeBounds, nodeCenter } from '../app/ic-002/canvas-lab/geometry.ts'
import { metadataString, type CanvasLabNode, type CanvasLabSnapshot } from '../app/ic-002/canvas-lab/model.ts'
import {
  parsePersistedCanvasLabDocument,
  serializeCanvasLabDocument,
} from '../app/ic-002/canvas-lab/persistence.ts'

function nodeById(nodes: readonly CanvasLabNode[], id: string): CanvasLabNode {
  const node = nodes.find((item) => item.id === id)
  assert.ok(node)
  return node
}

test('组内拖动子节点保持落点和原分组，并可撤销与恢复', () => {
  const grouped = createGroupFromSelection(initialCanvasLabDocument(), new Set(['text-1', 'audio-1']))
  assert.equal(grouped.ok, true)
  if (!grouped.ok) return
  const audio = nodeById(grouped.document.nodes, 'audio-1')
  const text = nodeById(grouped.document.nodes, 'text-1')
  const offset = { x: 20, y: 10 }
  const movedIds = new Set(['text-1', 'audio-1'])
  const preview = applyNodeMove(
    grouped.document.nodes,
    [text, audio].map((node) => ({ id: node.id, x: node.position.x, y: node.position.y })),
    offset,
  )
  assert.equal(findGroupDropTarget(movedIds, preview), null)
  const moved = finishNodeMove({
    nodes: grouped.document.nodes,
    initial: [text, audio].map((node) => ({ id: node.id, x: node.position.x, y: node.position.y })),
    movedIds,
    offset,
  })
  const movedAudio = nodeById(moved, 'audio-1')
  const movedText = nodeById(moved, 'text-1')
  assert.equal(metadataString(movedAudio, 'groupId'), 'group-1')
  assert.equal(metadataString(movedText, 'groupId'), 'group-1')
  assert.deepEqual(movedAudio.position, { x: audio.position.x + offset.x, y: audio.position.y + offset.y })
  assert.deepEqual(movedText.position, { x: text.position.x + offset.x, y: text.position.y + offset.y })
  assert.deepEqual(nodeById(moved, 'group-1').position, nodeById(grouped.document.nodes, 'group-1').position)

  const after = { ...grouped.document, nodes: moved }
  const history = recordHistory(emptyHistory<CanvasLabSnapshot>(), snapshotOf(grouped.document))
  const undone = undoHistory(history, snapshotOf(after))
  assert.equal(undone.ok, true)
  if (!undone.ok) return
  assert.deepEqual(undone.snapshot.nodes, grouped.document.nodes)
  const redone = redoHistory(undone.state, undone.snapshot)
  assert.equal(redone.ok, true)
  if (!redone.ok) return
  assert.deepEqual(redone.snapshot.nodes, moved)
  assert.deepEqual(parsePersistedCanvasLabDocument(serializeCanvasLabDocument(after)), after)
})

function createTwoGroups() {
  const first = createGroupFromSelection(initialCanvasLabDocument(), new Set(['text-1', 'audio-1']))
  assert.equal(first.ok, true)
  const second = createGroupFromSelection(first.document, new Set(['image-1', 'config-1']))
  assert.equal(second.ok, true)
  return second
}

test('整组移动穿过另一分组时子节点仍留在原组', () => {
  const second = createTwoGroups()
  const text = nodeById(second.document.nodes, 'text-1')
  const group2 = nodeById(second.document.nodes, 'group-2')
  const target = nodeCenter(group2)
  const origin = nodeCenter(text)
  const offset = { x: target.x - origin.x, y: target.y - origin.y }
  const movedIds = expandDragIds(second.document.nodes, new Set(['group-1']))
  const initial = second.document.nodes
    .filter((node) => movedIds.has(node.id))
    .map((node) => ({ id: node.id, x: node.position.x, y: node.position.y }))
  const preview = applyNodeMove(second.document.nodes, initial, offset)
  const previewText = nodeById(preview, 'text-1')
  assert.equal(isPointInBounds(nodeCenter(previewText), nodeBounds(nodeById(preview, 'group-2'))), true)
  assert.equal(findGroupDropTarget(movedIds, preview), null)
  const moved = finishNodeMove({
    nodes: second.document.nodes,
    initial,
    movedIds,
    offset,
  })
  for (const id of ['group-1', 'text-1', 'audio-1']) {
    const before = nodeById(second.document.nodes, id)
    const after = nodeById(moved, id)
    assert.equal(metadataString(after, 'groupId'), metadataString(before, 'groupId'))
    assert.deepEqual(after.position, { x: before.position.x + offset.x, y: before.position.y + offset.y })
  }
  assert.deepEqual(nodeById(moved, 'group-2').position, group2.position)
  assert.equal(metadataString(nodeById(moved, 'image-1'), 'groupId'), 'group-2')
})

test('子节点离开原组进入另一组时改挂并吸附到目标内边距', () => {
  const second = createTwoGroups()
  const audio = nodeById(second.document.nodes, 'audio-1')
  const group2 = nodeById(second.document.nodes, 'group-2')
  const target = nodeCenter(group2)
  const origin = nodeCenter(audio)
  const offset = { x: target.x - origin.x, y: target.y - origin.y }
  const preview = applyNodeMove(
    second.document.nodes,
    [{ id: audio.id, x: audio.position.x, y: audio.position.y }],
    offset,
  )
  const previewAudio = nodeById(preview, 'audio-1')
  assert.equal(isPointInBounds(nodeCenter(previewAudio), nodeBounds(nodeById(preview, 'group-1'))), false)
  assert.equal(findGroupDropTarget(new Set(['audio-1']), preview)?.id, 'group-2')
  const moved = finishNodeMove({
    nodes: second.document.nodes,
    initial: [{ id: audio.id, x: audio.position.x, y: audio.position.y }],
    movedIds: new Set(['audio-1']),
    offset,
  })
  const movedAudio = nodeById(moved, 'audio-1')
  assert.equal(metadataString(movedAudio, 'groupId'), 'group-2')
  assert.deepEqual(movedAudio.position, { x: group2.position.x + 24, y: group2.position.y + 24 })
  assert.equal(metadataString(nodeById(moved, 'text-1'), 'groupId'), 'group-1')
  assert.deepEqual(nodeById(moved, 'text-1').position, nodeById(second.document.nodes, 'text-1').position)
})
