import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  classifyClipboardPayload,
  firstClipboardImageType,
  firstClipboardTextItem,
  normalizeClipboardText,
} from '../app/ic-002/canvas-lab/clipboard.ts'
import { initialCanvasLabDocument } from '../app/ic-002/canvas-lab/document.ts'
import {
  applyNodeMove,
  copyNodes,
  deleteNodes,
  finishNodeMove,
  insertMediaList,
  insertTextAtCenter,
  pasteNodes,
} from '../app/ic-002/canvas-lab/editing.ts'
import {
  createGroupFromSelection,
  expandDragIds,
  findContainingGroupId,
  findGroupDropTarget,
  snapNodesIntoGroup,
} from '../app/ic-002/canvas-lab/grouping.ts'
import {
  HISTORY_LIMIT,
  emptyHistory,
  redoHistory,
  recordHistory,
  snapshotOf,
  undoHistory,
} from '../app/ic-002/canvas-lab/history.ts'
import { metadataString, type CanvasLabSnapshot } from '../app/ic-002/canvas-lab/model.ts'
import {
  CANVAS_LAB_STORAGE_KEY,
  parsePersistedCanvasLabDocument,
  serializeCanvasLabDocument,
} from '../app/ic-002/canvas-lab/persistence.ts'

const CENTER = { x: 540, y: 320 }

test('粘贴文本后历史支持 5→6→5→6 并限制历史长度', () => {
  const initial = initialCanvasLabDocument()
  const pasted = insertTextAtCenter(initial, '  第一行粘贴\n第二行粘贴  ', CENTER)
  assert.ok(pasted)
  assert.equal(pasted.document.nodes.length, 6)
  assert.equal(pasted.node.id, 'text-2')
  assert.equal(pasted.node.metadata.content, '第一行粘贴\n第二行粘贴')
  assert.equal(pasted.node.title, '第一行粘贴\n第二行粘贴')
  assert.equal(pasted.node.position.x, CENTER.x - pasted.node.width / 2)

  let history = recordHistory(emptyHistory<CanvasLabSnapshot>(), snapshotOf(initial))
  let doc = pasted.document
  const undone = undoHistory(history, snapshotOf(doc))
  assert.equal(undone.ok, true)
  if (!undone.ok) return
  history = undone.state
  doc = { ...doc, ...undone.snapshot }
  assert.equal(doc.nodes.length, 5)
  assert.equal(undoHistory(history, snapshotOf(doc)).ok, false)

  const redone = redoHistory(history, snapshotOf(doc))
  assert.equal(redone.ok, true)
  if (!redone.ok) return
  doc = { ...doc, ...redone.snapshot }
  assert.equal(doc.nodes.length, 6)
  assert.equal(redoHistory(redone.state, snapshotOf(doc)).ok, false)

  let long = emptyHistory<number>()
  for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
    long = recordHistory(long, index)
  }
  assert.equal(long.past.length, HISTORY_LIMIT)
  assert.equal(long.past[0], 5)
  const undoneLong = undoHistory(long, 100)
  assert.equal(undoneLong.ok && undoneLong.snapshot, HISTORY_LIMIT + 4)
})

test('分组选择校验、外框留白与删除分组后解除引用', () => {
  const doc = initialCanvasLabDocument()
  const grouped = createGroupFromSelection(doc, new Set(['text-1', 'audio-1']))
  assert.equal(grouped.ok, true)
  if (!grouped.ok) return
  assert.equal(grouped.group.id, 'group-1')
  assert.equal(grouped.group.type, 'group')
  assert.deepEqual(grouped.group.position, { x: 16, y: 36 })
  assert.equal(grouped.group.width, 308)
  assert.equal(grouped.group.height, 328)
  assert.equal(grouped.group.ports.length, 0)
  assert.equal(grouped.document.nodes.length, 6)
  assert.equal(metadataString(grouped.document.nodes[0]!, 'groupId'), 'group-1')
  assert.equal(metadataString(grouped.document.nodes[1]!, 'groupId'), 'group-1')
  assert.equal(createGroupFromSelection(doc, new Set(['text-1'])).ok, false)
  const alreadyGrouped = createGroupFromSelection(grouped.document, new Set(['text-1', 'image-1']))
  assert.equal(alreadyGrouped.ok, false)
  const withGroup = createGroupFromSelection(grouped.document, new Set(['group-1', 'image-1']))
  assert.equal(withGroup.ok, false)

  const deleted = deleteNodes(grouped.document, new Set(['group-1']))
  assert.deepEqual(deleted.deletedIds, ['group-1'])
  assert.equal(deleted.document.nodes.length, 5)
  assert.equal(metadataString(deleted.document.nodes[0]!, 'groupId'), undefined)
  const deleteChild = deleteNodes(grouped.document, new Set(['text-1']))
  assert.equal(deleteChild.document.nodes.length, 5)
  assert.equal(
    deleteChild.document.nodes.some((item) => item.id === 'group-1'),
    true,
  )
  assert.equal(
    metadataString(
      deleteChild.document.nodes.find((item) => item.id === 'audio-1')!,
      'groupId',
    ),
    'group-1',
  )
})

test('拖动组会带上子节点，拖入分组吸附并限制内边距', () => {
  const doc = initialCanvasLabDocument()
  const grouped = createGroupFromSelection(doc, new Set(['text-1', 'audio-1']))
  assert.equal(grouped.ok, true)
  if (!grouped.ok) return
  const ids = expandDragIds(grouped.document.nodes, new Set(['group-1']))
  assert.deepEqual([...ids].sort(), ['audio-1', 'group-1', 'text-1'])
  const initial = grouped.document.nodes
    .filter((item) => ids.has(item.id))
    .map((item) => ({ id: item.id, x: item.position.x, y: item.position.y }))
  const moved = finishNodeMove({
    nodes: grouped.document.nodes,
    initial,
    movedIds: ids,
    offset: { x: 100, y: 50 },
  })
  assert.deepEqual(moved.find((item) => item.id === 'group-1')?.position, { x: 116, y: 86 })
  assert.deepEqual(moved.find((item) => item.id === 'text-1')?.position, { x: 140, y: 110 })

  const image = grouped.document.nodes.find((item) => item.id === 'image-1')!
  assert.equal(findContainingGroupId(image, grouped.document.nodes), undefined)
  const group = grouped.document.nodes.find((item) => item.id === 'group-1')!
  const small = {
    id: 'small-1',
    type: 'text' as const,
    title: '拖入节点',
    position: { x: 600, y: 600 },
    width: 80,
    height: 60,
    ports: [],
    metadata: {},
  }
  const center = { x: group.position.x + group.width / 2, y: group.position.y + group.height / 2 }
  const draggedSmall = finishNodeMove({
    nodes: [...grouped.document.nodes, small],
    initial: [{ id: 'small-1', x: small.position.x, y: small.position.y }],
    movedIds: new Set(['small-1']),
    offset: {
      x: center.x - (small.position.x + small.width / 2),
      y: center.y - (small.position.y + small.height / 2),
    },
  })
  const movedSmall = draggedSmall.find((item) => item.id === 'small-1')!
  assert.equal(metadataString(movedSmall, 'groupId'), 'group-1')
  assert.deepEqual(movedSmall.position, { x: group.position.x + 24, y: group.position.y + 24 })

  const dropSelf = findGroupDropTarget(new Set(['group-1']), [group])
  assert.equal(dropSelf, null)
  const snapNoop = snapNodesIntoGroup([group], new Set(['group-1']), group)
  assert.deepEqual(snapNoop, [group])
  const preview = applyNodeMove(grouped.document.nodes, initial, { x: 10, y: 0 })
  assert.equal(preview.find((item) => item.id === 'text-1')?.position.x, 50)
})

test('将子节点拖出分组会清除 groupId', () => {
  const grouped = createGroupFromSelection(initialCanvasLabDocument(), new Set(['text-1', 'audio-1']))
  assert.equal(grouped.ok, true)
  if (!grouped.ok) return
  const text = grouped.document.nodes.find((item) => item.id === 'text-1')!
  const moved = finishNodeMove({
    nodes: grouped.document.nodes,
    initial: [{ id: 'text-1', x: text.position.x, y: text.position.y }],
    movedIds: new Set(['text-1']),
    offset: { x: 900, y: 0 },
  })
  const movedText = moved.find((item) => item.id === 'text-1')!
  assert.equal(metadataString(movedText, 'groupId'), undefined)
  assert.equal(findGroupDropTarget(new Set(['text-1']), moved), null)
})

test('复制、粘贴节点重映射分组与连线并保留原节点', () => {
  const grouped = createGroupFromSelection(initialCanvasLabDocument(), new Set(['text-1', 'audio-1']))
  assert.equal(grouped.ok, true)
  if (!grouped.ok) return
  const docWithEdge = {
    ...grouped.document,
    edges: [
      {
        id: 'edge-1',
        fromNodeId: 'text-1',
        fromPortId: 'out',
        toNodeId: 'audio-1',
        toPortId: 'in',
      },
    ],
  }
  const copied = copyNodes(docWithEdge, new Set(['group-1']))
  assert.ok(copied)
  assert.deepEqual(copied.nodes.map((item) => item.id).sort(), ['audio-1', 'group-1', 'text-1'])
  assert.equal(copied.edges.length, 1)
  const pasted = pasteNodes(docWithEdge, copied, CENTER)
  assert.ok(pasted)
  assert.equal(pasted.document.nodes.length, 9)
  assert.equal(pasted.document.edges.length, 2)
  const newGroup = pasted.document.nodes.find((item) => item.type === 'group' && item.id !== 'group-1')
  assert.ok(newGroup)
  assert.match(newGroup.title, /Copy$/)
  const newText = pasted.document.nodes.find((item) => item.id === 'text-2')
  assert.ok(newText)
  assert.equal(newText.title, '开场旁白 Copy')
  assert.equal(metadataString(newText, 'groupId'), newGroup.id)
  const newEdge = pasted.document.edges.find((item) => item.id !== 'edge-1')
  assert.ok(newEdge)
  assert.equal(newEdge.fromNodeId, newText.id)
  assert.equal(newEdge.toNodeId, 'audio-2')
  assert.equal(copyNodes(docWithEdge, new Set()), null)
})

test('剪贴板载荷分类优先媒体并区分空值与警告', () => {
  assert.equal(normalizeClipboardText('  两行\n文本  '), '两行\n文本')
  const text = classifyClipboardPayload({ text: '  第一行\n第二行  ', files: [] })
  assert.deepEqual(text, { kind: 'text', text: '第一行\n第二行', warning: null })
  const empty = classifyClipboardPayload({ text: '   ', files: [] })
  assert.deepEqual(empty, { kind: 'empty', warning: '剪贴板中没有可粘贴的文本、图片或视频' })
  const media = classifyClipboardPayload({
    text: '忽略文本',
    files: [
      { name: 'clip.png', type: 'image/png', size: 12 },
      { name: 'clip.mp4', type: 'video/mp4', size: 34 },
    ],
  })
  assert.equal(media.kind, 'media')
  if (media.kind === 'media') {
    assert.deepEqual(media.items, [
      { kind: 'image', fileName: 'clip.png', mimeType: 'image/png', bytes: 12 },
      { kind: 'video', fileName: 'clip.mp4', mimeType: 'video/mp4', bytes: 34 },
    ])
    assert.equal(media.warning, null)
  }
  const rejected = classifyClipboardPayload({
    text: '保留文本',
    files: [{ name: 'empty.png', type: 'image/png', size: 0 }],
  })
  assert.equal(rejected.kind, 'text')
  assert.equal(rejected.warning, '仅支持粘贴非空的图片和视频文件')
  const emptyFile = classifyClipboardPayload({
    text: '',
    files: [{ name: 'note.txt', type: 'text/plain', size: 4 }],
  })
  assert.equal(emptyFile.kind, 'empty')
  assert.equal(emptyFile.warning, '仅支持粘贴非空的图片和视频文件')

  assert.deepEqual(firstClipboardImageType([{ types: ['text/plain'] }, { types: ['image/png'] }]), {
    itemIndex: 1,
    mimeType: 'image/png',
  })
  assert.equal(firstClipboardImageType([{ types: ['text/plain'] }]), null)
  assert.equal(firstClipboardTextItem([{ types: ['image/png'] }, { types: ['text/plain'] }]), 1)
})

test('媒体节点插入校验类型并批量偏移位置', () => {
  const doc = initialCanvasLabDocument()
  const invalid = insertMediaList(
    doc,
    [{ kind: 'image', fileName: 'bad.png', mimeType: 'video/mp4', bytes: 10 }],
    CENTER,
  )
  assert.equal(invalid, null)
  const inserted = insertMediaList(
    doc,
    [
      { kind: 'image', fileName: 'paste.png', mimeType: 'image/png', bytes: 42 },
      { kind: 'video', fileName: 'paste.mp4', mimeType: 'video/mp4', bytes: 84 },
    ],
    CENTER,
  )
  assert.ok(inserted)
  assert.equal(inserted.nodes.length, 2)
  assert.deepEqual(
    inserted.nodes.map((item) => [item.id, item.type]),
    [
      ['image-2', 'image'],
      ['video-2', 'video'],
    ],
  )
  assert.deepEqual(inserted.nodes[0]?.position, { x: CENTER.x - 150, y: CENTER.y - 85 })
  assert.deepEqual(inserted.nodes[1]?.position, { x: CENTER.x + 48 - 160, y: CENTER.y + 48 - 90 })
  assert.equal(inserted.document.nodes.length, 7)
  const text = insertTextAtCenter(inserted.document, '   ', CENTER)
  assert.equal(text, null)
})

test('持久化文档往返保留分组且拒绝损坏数据', () => {
  const grouped = createGroupFromSelection(initialCanvasLabDocument(), new Set(['text-1', 'audio-1']))
  assert.equal(grouped.ok, true)
  if (!grouped.ok) return
  const raw = serializeCanvasLabDocument(grouped.document)
  const parsed = parsePersistedCanvasLabDocument(raw)
  assert.deepEqual(parsed, grouped.document)
  assert.equal(raw.includes('history'), false)
  assert.equal(CANVAS_LAB_STORAGE_KEY, 'optisensus.ic-002.canvas-lab.v1')
  assert.equal(parsePersistedCanvasLabDocument(null), null)
  assert.equal(parsePersistedCanvasLabDocument('{bad json'), null)
  assert.equal(
    parsePersistedCanvasLabDocument(JSON.stringify({ version: 2, document: grouped.document })),
    null,
  )
  const brokenGroup = structuredClone(grouped.document) as typeof grouped.document
  const first = brokenGroup.nodes[0]
  if (first) first.metadata.groupId = 'group-missing'
  assert.equal(parsePersistedCanvasLabDocument(serializeCanvasLabDocument(brokenGroup)), null)
  const duplicate = structuredClone(grouped.document) as typeof grouped.document
  const second = duplicate.nodes[1]
  if (second) second.id = duplicate.nodes[0]?.id ?? 'dup'
  assert.equal(parsePersistedCanvasLabDocument(serializeCanvasLabDocument(duplicate)), null)
})
