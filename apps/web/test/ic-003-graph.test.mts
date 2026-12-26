import assert from 'node:assert/strict'
import { test } from 'node:test'
import { graphPorts } from '../app/ic-003/media-lab/graph-actions.ts'
import { initialLabDocument } from '../app/ic-003/media-lab/document.ts'
import { connectionViolation } from '../app/ic-003/media-lab/connection-rules.ts'
import { parseGraphSnapshot } from '../app/ic-003/media-lab/graph-snapshot.ts'
import {
  connectLabNodes,
  disconnectLabEdge,
  deleteLabNodes,
  deriveLabMedia,
} from '../app/ic-003/media-lab/document-ops.ts'

test('画布初始媒体节点、摘要和素材引用固定，端口与文件类型匹配', () => {
  const doc = initialLabDocument()
  assert.deepEqual(
    doc.nodes.map((node) => [node.id, node.type]),
    [
      ['video-1', 'video'],
      ['audio-1', 'audio'],
      ['image-1', 'image'],
      ['text-1', 'text'],
      ['config-1', 'config'],
    ],
  )
  assert.deepEqual(
    doc.media.map((entry) => [entry.storageKey, entry.mimeType]),
    [
      ['video:cfr30', 'video/webm'],
      ['audio:pace', 'audio/wav'],
      ['image:mask', 'image/png'],
    ],
  )
  assert.equal(doc.edges.length, 0)
  assert.deepEqual(doc.nodes[0]!.metadata.assetReference, {
    assetId: 'ast_synth_video',
    referenceId: 'ref_synth_video',
    versionLinkId: 'alv_synth_video',
  })
})

test('端口连线拒绝错误类型、自连与重复，允许音轨分离和取帧关系', () => {
  const doc = initialLabDocument()
  const audioToImage = connectLabNodes(doc, {
    fromNodeId: 'audio-1',
    toNodeId: 'image-1',
  })
  assert.equal(audioToImage.ok, false)
  if (!audioToImage.ok) assert.match(audioToImage.reason, /不兼容|非法/)
  const imageToAudio = connectLabNodes(doc, { fromNodeId: 'image-1', toNodeId: 'audio-1' })
  assert.equal(imageToAudio.ok, false)
  const self = connectLabNodes(doc, { fromNodeId: 'video-1', toNodeId: 'video-1' })
  assert.equal(self.ok, false)
  if (!self.ok) assert.match(self.reason, /自身/)
  const videoToText = connectLabNodes(doc, { fromNodeId: 'video-1', toNodeId: 'text-1' })
  assert.equal(videoToText.ok, false)
  const valid = connectLabNodes(doc, { fromNodeId: 'video-1', toNodeId: 'audio-1' })
  assert.equal(valid.ok, true)
  if (!valid.ok) return
  assert.equal(valid.document.edges.length, 1)
  assert.equal(valid.document.edges[0]!.fromPortId, 'out')
  assert.equal(valid.document.edges[0]!.toPortId, 'in')
  const duplicate = connectLabNodes(valid.document, {
    fromNodeId: 'video-1',
    toNodeId: 'audio-1',
  })
  assert.equal(duplicate.ok, false)
  if (!duplicate.ok) assert.match(duplicate.reason, /重复/)
  const videoToImage = connectLabNodes(doc, { fromNodeId: 'video-1', toNodeId: 'image-1' })
  assert.equal(videoToImage.ok, true)
  const textToImage = connectLabNodes(doc, { fromNodeId: 'text-1', toNodeId: 'image-1' })
  assert.equal(textToImage.ok, true)
  const videoNode = doc.nodes[0]!
  const audioNode = doc.nodes[1]!
  assert.equal(connectionViolation(videoNode, videoNode.ports[1]!, audioNode, audioNode.ports[0]!), null)
  assert.match(
    connectionViolation(audioNode, audioNode.ports[1]!, doc.nodes[2]!, doc.nodes[2]!.ports[0]!) ?? '',
    /不兼容/,
  )
})

test('分离派生节点后删除原片节点，仍被派生节点使用的原片与引用受保护', () => {
  const doc = initialLabDocument()
  const derived = deriveLabMedia(doc, {
    sourceNodeId: 'video-1',
    nodeId: 'audio-extract-1',
    edgeId: 'edge-audio-extract-1',
    title: 'cfr30-sample 音频.wav',
    type: 'audio',
    media: {
      storageKey: 'audio:extract-1',
      path: 'derived/cfr30-sample-audio.wav',
      mimeType: 'audio/wav',
      bytes: 192044,
    },
    metadata: { derivedKind: 'audio-extract' },
  })
  assert.equal(derived.ok, true)
  if (!derived.ok) return
  assert.equal(derived.document.nodes.length, 6)
  assert.equal(derived.document.edges.length, 1)
  assert.equal(derived.document.media.length, 4)
  assert.equal(derived.node.metadata.storageKey, 'audio:extract-1')
  assert.equal(derived.node.metadata.sourceNodeId, 'video-1')
  assert.equal(derived.node.metadata.sourceStorageKey, 'video:cfr30')
  assert.deepEqual(derived.node.metadata.assetReference, {
    assetId: 'ast_synth_video',
    referenceId: 'ref_synth_video',
    versionLinkId: 'alv_synth_video',
  })
  const duplicate = deriveLabMedia(derived.document, {
    sourceNodeId: 'video-1',
    nodeId: 'audio-extract-1',
    edgeId: 'edge-dup',
    title: '重复',
    type: 'audio',
    media: {
      storageKey: 'audio:dup',
      path: 'derived/dup.wav',
      mimeType: 'audio/wav',
      bytes: 1,
    },
  })
  assert.equal(duplicate.ok, false)
  const wrongMedia = deriveLabMedia(doc, {
    sourceNodeId: 'video-1',
    nodeId: 'audio-bad',
    edgeId: 'edge-bad',
    title: '错误类型',
    type: 'audio',
    media: {
      storageKey: 'audio:bad',
      path: 'derived/bad.wav',
      mimeType: 'video/webm',
      bytes: 1,
    },
  })
  assert.equal(wrongMedia.ok, false)
})

test('删除原片后仍被派生节点使用的媒体与素材引用继续保留', () => {
  const doc = initialLabDocument()
  const derived = deriveLabMedia(doc, {
    sourceNodeId: 'video-1',
    nodeId: 'audio-extract-1',
    edgeId: 'edge-audio-extract-1',
    title: 'cfr30-sample 音频.wav',
    type: 'audio',
    media: {
      storageKey: 'audio:extract-1',
      path: 'derived/cfr30-sample-audio.wav',
      mimeType: 'audio/wav',
      bytes: 192044,
    },
    metadata: { derivedKind: 'audio-extract' },
  })
  assert.equal(derived.ok, true)
  if (!derived.ok) return
  const deleted = deleteLabNodes(derived.document, ['video-1'])
  assert.deepEqual(deleted.deletedNodeIds, ['video-1'])
  assert.deepEqual(deleted.deletedEdgeIds, ['edge-audio-extract-1'])
  assert.deepEqual(deleted.deletedMediaKeys, [])
  assert.deepEqual(deleted.protectedMediaKeys, ['video:cfr30'])
  assert.deepEqual(deleted.protectedAssetReferences, ['ref_synth_video'])
  assert.deepEqual(deleted.releasedAssetReferences, [])
  assert.ok(deleted.document.nodes.some((node) => node.id === 'audio-extract-1'))
  assert.equal(
    deleted.document.media.some((entry) => entry.storageKey === 'video:cfr30'),
    true,
  )

  const lastGone = deleteLabNodes(deleted.document, ['audio-extract-1'])
  assert.deepEqual(lastGone.deletedMediaKeys.sort(), ['audio:extract-1', 'video:cfr30'])
  assert.deepEqual(lastGone.releasedAssetReferences, ['ref_synth_video'])
  assert.equal(lastGone.document.media.length, 2)

  const noop = deleteLabNodes(doc, [])
  assert.equal(noop.document.nodes.length, 5)
  assert.deepEqual(noop.deletedMediaKeys, [])
  assert.throws(() => deleteLabNodes(doc, ['missing']), /不存在/)
})

test('IC-003｜只断开指定连线，保留共享端点、素材和其他边，重连仍校验重复', () => {
  const pair = { fromNodeId: 'video-1', toNodeId: 'audio-1' }
  const first = connectLabNodes(initialLabDocument(), pair)
  assert.ok(first.ok)
  const second = connectLabNodes(first.document, { ...pair, toNodeId: 'image-1' })
  assert.ok(second.ok)
  const third = connectLabNodes(second.document, { ...pair, fromNodeId: 'text-1' })
  assert.ok(third.ok)
  const before = structuredClone(third.document)
  const removed = disconnectLabEdge(third.document, first.edge.id)
  assert.ok(removed.ok)
  assert.deepEqual(third.document, before)
  assert.deepEqual(removed.document, { ...before, edges: before.edges.slice(1) })
  const missing = disconnectLabEdge(removed.document, first.edge.id)
  assert.ok(!missing.ok)
  assert.match(missing.reason, /连线不存在/)
  const reconnected = connectLabNodes(removed.document, pair)
  assert.ok(reconnected.ok)
  assert.equal(new Set(reconnected.document.edges.map((edge) => edge.id)).size, 3)
  const duplicate = connectLabNodes(reconnected.document, pair)
  assert.ok(!duplicate.ok)
  assert.match(duplicate.reason, /重复/)
})

test('IC-003｜重载恢复图谱与引用，拒绝损坏或非法的连线', () => {
  const doc = initialLabDocument()
  const pair = { fromNodeId: 'video-1', toNodeId: 'audio-1' }
  const connected = connectLabNodes(doc, pair)
  assert.ok(connected.ok)
  assert.deepEqual(parseGraphSnapshot(JSON.stringify(connected.document)), connected.document)
  assert.equal(parseGraphSnapshot('{'), null)
  const invalid = { ...connected.edge, toNodeId: 'video-1' }
  assert.equal(parseGraphSnapshot(JSON.stringify({ ...doc, edges: [invalid] })), null)
  assert.equal(parseGraphSnapshot(JSON.stringify({ ...doc, edges: [connected.edge, connected.edge] })), null)
  assert.equal(parseGraphSnapshot(JSON.stringify({ ...doc, media: [] })), null)
})

test('IC-003｜删除选中端口后保留另一端并回退到可连接项，不覆盖主动选择', () => {
  const doc = initialLabDocument()
  const selected = graphPorts(doc, 'video-1:out', 'video-1:in')
  assert.equal(selected.toValue, 'video-1:in')
  const noAudio = deleteLabNodes(doc, ['audio-1']).document
  const target = graphPorts(noAudio, 'video-1:out', 'audio-1:in')
  assert.equal(target.fromValue, 'video-1:out')
  assert.equal(target.toValue, 'image-1:in')
  const noVideo = deleteLabNodes(noAudio, ['video-1']).document
  const source = graphPorts(noVideo, target.fromValue, target.toValue)
  assert.equal(source.fromValue, 'text-1:out')
  assert.equal(source.toValue, 'image-1:in')
  const empty = graphPorts({ nodes: [], edges: [], media: [] }, source.fromValue, source.toValue)
  assert.equal(empty.fromValue, '')
  assert.equal(empty.toValue, '')
})

test('IC-003｜断开最后一条派生连线再重载，原片和派生素材引用仍有效', () => {
  const doc = initialLabDocument()
  const derived = deriveLabMedia(doc, {
    sourceNodeId: 'video-1',
    nodeId: 'audio-extract-1',
    edgeId: 'edge-audio-extract-1',
    title: '合成音轨',
    type: 'audio',
    media: { storageKey: 'audio:extract-1', path: 'derived/sample.wav', mimeType: 'audio/wav', bytes: 128 },
  })
  assert.ok(derived.ok)
  const removed = disconnectLabEdge(derived.document, derived.edge.id)
  assert.ok(removed.ok)
  const restored = parseGraphSnapshot(JSON.stringify(removed.document))
  assert.ok(restored)
  assert.deepEqual(restored, { ...derived.document, edges: [] })
  const deleted = deleteLabNodes(restored, ['video-1'])
  assert.deepEqual(deleted.deletedEdgeIds, [])
  assert.deepEqual(deleted.protectedMediaKeys, ['video:cfr30'])
  assert.deepEqual(deleted.protectedAssetReferences, ['ref_synth_video'])
})
