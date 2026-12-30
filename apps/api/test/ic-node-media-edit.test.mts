import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replaceMedia } from '../src/canvas-node-media-edit.ts'
import { createEmptyCanvasDocument } from '../src/canvas/document.ts'
import type { CanvasNode } from '../src/canvas/types.ts'

for (const type of ['image', 'video', 'audio'] as const) {
  test('IC-NODE-MEDIA-EDIT 原位替换保留连线与参数，拒绝错误类型 ' + type, () => {
    const node: CanvasNode = {
      id: 'source',
      type,
      title: '原片',
      position: { x: 13, y: 25 },
      width: 300,
      height: 180,
      ports: [{ direction: 'output', id: 'out', mediaType: type }],
      metadata: {
        prompt: '保留',
        count: 3,
        storageKey: 'old',
        dataUrl: 'old',
        mask: 'old',
        trimStart: 4,
        generationInvocationId: 'old-task',
        generationSnapshot: { prompt: '旧原文' },
        assetReference: { assetId: 'old', versionId: 'v1' },
      },
    }
    const doc = createEmptyCanvasDocument()
    doc.nodes.push(node, { ...node, id: 'next', ports: [{ direction: 'input', id: 'in', mediaType: 'any' }] })
    doc.edges.push({ id: 'edge', fromNodeId: 'source', fromPortId: 'out', toNodeId: 'next', toPortId: 'in' })
    const before = structuredClone(doc)
    const ref = { assetId: 'new', versionId: 'v2', referenceId: 'ref', versionLinkId: 'link' }
    const media = {
      storageKey: 'replacement',
      path: 'media/new',
      mimeType: type + '/webm',
      bytes: 32,
      sha256: 'a'.repeat(64),
    }
    const saved = replaceMedia(doc, 'source', { ref, media })
    assert.deepEqual(saved.nodes[0], {
      ...node,
      metadata: {
        prompt: '保留',
        count: 3,
        storageKey: 'replacement',
        assetReference: ref,
        bytes: 32,
        mimeType: media.mimeType,
        sha256: media.sha256,
      },
    })
    assert.deepEqual(saved.edges, before.edges)
    assert.deepEqual(saved.media, [media])
    assert.throws(() => replaceMedia(doc, 'source', { ref, media: { ...media, mimeType: 'text/plain' } }))
    assert.deepEqual(doc, before)
  })
}
