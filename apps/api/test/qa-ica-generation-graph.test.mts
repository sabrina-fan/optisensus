import assert from 'node:assert/strict'
import test from 'node:test'
const { createEmptyCanvasDocument, parseCanvasDocument } = (await import(
  new URL('../dist/canvas/index.js', import.meta.url).href
)) as typeof import('../src/canvas/index.js')
const { diffDocuments, assertChangeWithinAllowedNodes } = (await import(
  new URL('../dist/canvas-assistant/diff.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/diff.js')
const { generationGraph, validateGenerationGraph } = (await import(
  new URL('../dist/canvas-assistant/generation-graph.js', import.meta.url).href
)) as typeof import('../src/canvas-assistant/generation-graph.js')
import type { GenerationKind } from '../src/canvas-assistant/generation-fields.ts'
import type { GenerationInput } from '../src/canvas-assistant/generation-types.ts'

function node(id: string, type: string, mediaType = type) {
  return {
    id,
    type,
    title: id,
    width: 320,
    height: 240,
    position: { x: 20, y: 30 },
    ports: [{ id: 'source', direction: 'output', mediaType }],
    metadata: { status: 'success', content: '上游不应追加' },
  }
}
function input(kind: GenerationKind = 'image', ids: string[] = []) {
  const document = parseCanvasDocument({
    ...createEmptyCanvasDocument(),
    nodes: [
      node('text', 'text'),
      node('a', 'image'),
      node('b', 'panorama', 'image'),
      node('music', 'audio'),
      node('clip', 'video'),
      node('other', 'config', 'any'),
    ],
  })
  const req = {
    canvas: { id: 'canvas', version: 4, status: 'active', document },
    expectedVersion: 4,
    scope: {
      userId: 'person',
      projectId: 'project',
      workspaceId: 'ws',
      ownerNamespace: 'ns',
      workbench: 'ic',
    },
    allowedNodeIds: document.nodes.map((n) => n.id),
    name: 'generate_' + kind,
    key: 'media-turn-1',
    grantId: 'grant-1',
  }
  const profile = {
    profileKey: 'chosen',
    modelId: 'synthetic',
    configVersion: 2,
    provider: 'test',
    purpose: kind === 'audio' ? 'speech.synthesize' : 'media.generate',
  }
  return {
    req,
    profile,
    kind,
    args: { prompt: '  完整正文 🎥\n第二句  ', sourceNodeIds: ids },
    references: [],
  } as unknown as GenerationInput
}
test('草稿保留精确正文与顺序，不改变旧图，单个提案支持反向还原', () => {
  const data = input('video', ['b', 'text', 'a', 'music', 'clip'])
  Object.assign(data.args, { seconds: 5, generateAudio: false, size: '16:9', title: '分镜' })
  const snapshot = structuredClone(data)
  validateGenerationGraph(data)
  const change = generationGraph(data, null)
  const { afterDocument: after, beforeDocument: before } = change
  assert.deepEqual(data, snapshot)
  assert.deepEqual(before, snapshot.req.canvas.document)
  assert.equal(before.autoTitlePending, true)
  assert.equal(after.autoTitlePending, false)
  assert.equal(change.grantId, 'grant-1')
  assert.equal(change.canvasId, 'canvas')
  assert.equal(change.baseVersion, 4)
  assert.deepEqual(change.scope, data.req.scope)
  assert.equal(change.operations.length, 1)
  assert.equal(change.operations[0]?.tool, 'generate_video')
  const target = after.nodes.at(-1)!
  assert.equal(target.type, 'video')
  assert.equal(target.title, '分镜')
  assert.deepEqual(change.operations[0]?.targetIds, [target.id])
  assert.deepEqual(after.nodes.slice(0, -1), before.nodes)
  assert.deepEqual(
    after.edges.map((e) => e.fromNodeId),
    ['b', 'text', 'a', 'music', 'clip'],
  )
  assert.deepEqual(
    after.edges.map((e) => e.referenceOrder),
    [0, 1, 2, 3, 4],
  )
  assert.ok(after.edges.every((e) => e.toNodeId === target.id && e.fromPortId === 'source'))
  assert.equal(target.metadata.prompt, data.args.prompt)
  assert.equal(target.metadata.excludeUpstreamText, true)
  assert.equal(target.metadata.mediaTurnKey, data.req.key)
  assert.equal(target.metadata.generationOutputIndex, 0)
  assert.equal(target.metadata.status, 'idle')
  assert.equal(target.metadata.generateAudio, false)
  assert.equal(target.metadata.seconds, 5)
  assert.equal(target.metadata.size, '16:9')
  assert.equal(target.metadata.model, 'synthetic')
  assert.equal(target.metadata.profileKey, 'chosen')
  assert.equal(target.metadata.configVersion, 2)
  assert.deepEqual(target.metadata.sourceNodeIds, data.args.sourceNodeIds)
  assert.equal(target.metadata.assetReference, undefined)
  assert.equal(target.metadata.generationInvocationId, undefined)
  assert.deepEqual(after.media, [])
  assert.deepEqual(after, parseCanvasDocument(after))
  assert.deepEqual(diffDocuments(after, before).removedNodeIds, [target.id])
  assert.deepEqual(
    diffDocuments(after, before).removedEdgeIds,
    after.edges.map((e) => e.id),
  )
  assertChangeWithinAllowedNodes(before, after, new Set(data.req.allowedNodeIds))
  assert.deepEqual(generationGraph(data, null), change)
})
function image(index: number) {
  return {
    assetId: 'asset-' + index,
    versionId: 'version-' + index,
    digest: 'a'.repeat(64),
    mediaType: 'image/png',
    byteSize: 800,
    width: 32,
    height: 25,
  }
}
const execution = {
  status: 'succeeded' as const,
  taskId: 'task-1',
  usageId: 'usage_1',
  artifacts: [image(0), image(1)],
}
test('逆序编辑两图按归档版本各建一个节点，复用来源，不因摘要相同覆盖', () => {
  const data = input('image', ['b', 'a'])
  data.req.name = 'edit_image'
  data.args.count = 2
  const original = structuredClone(data)
  validateGenerationGraph(data)
  const draft = generationGraph(data, null)
  assert.equal(draft.afterDocument.nodes.length, draft.beforeDocument.nodes.length + 1)
  assert.equal(draft.afterDocument.nodes.at(-1)?.metadata.count, 2)
  const change = generationGraph(data, execution)
  assert.deepEqual(data, original)
  const { beforeDocument: before, afterDocument: after } = change
  const nodes = after.nodes.slice(before.nodes.length)
  assert.equal(nodes.length, 2)
  assert.equal(nodes[0]?.id, draft.afterDocument.nodes.at(-1)?.id)
  assert.equal(after.media.length, 2)
  assert.equal(new Set(after.media.map((m) => m.path)).size, 2)
  assert.deepEqual(
    change.operations[0]?.targetIds,
    nodes.map((n) => n.id),
  )
  for (const [i, n] of nodes.entries()) {
    const meta = n.metadata
    assert.deepEqual(
      after.edges.filter((e) => e.toNodeId === n.id).map((e) => e.fromNodeId),
      ['b', 'a'],
    )
    assert.equal(meta.status, 'success')
    assert.equal(meta.generationInvocationId, 'task-1')
    assert.equal(meta.generationOutputIndex, i)
    assert.deepEqual(meta.assetReference, { assetId: 'asset-' + i, versionId: 'version-' + i })
    assert.equal(meta.sha256, 'a'.repeat(64))
    assert.equal(meta.bytes, 800)
    assert.equal(meta.naturalWidth, 32)
    assert.equal(meta.naturalHeight, 25)
    const item = after.media.find((m) => m.storageKey === meta.storageKey)!
    assert.match(item.storageKey, /^image:/)
    assert.match(item.path, /^media\/[\w.-]+\.png$/)
    assert.equal(item.mimeType, 'image/png')
    assert.equal(item.sha256, meta.sha256)
    assert.equal(item.bytes, meta.bytes)
  }
  assert.deepEqual(after.nodes.slice(0, -2), before.nodes)
  assert.deepEqual(generationGraph(data, execution), change)
})
test('空来源可独立生成，每份版本和媒体摘要必须与结果种类相符', () => {
  const data = input()
  validateGenerationGraph(data)
  const one = { ...execution, artifacts: [image(0)] }
  const change = generationGraph(data, one)
  assert.equal(change.afterDocument.edges.length, 0)
  const invalid = { code: 'ASSISTANT_INVOCATION_FAILED' }
  for (const status of ['pending', 'failed', 'cancelled'] as const)
    assert.throws(() => generationGraph(data, { ...one, status }), invalid)
  assert.throws(() => generationGraph(data, execution), invalid)
  data.args.count = 2
  for (const patch of [
    { assetId: '' },
    { versionId: '' },
    { versionId: 'version-0' },
    { versionId: '../bad' },
    { digest: 'abc' },
    { byteSize: 0 },
    { byteSize: 1.5 },
    { width: 0 },
    { mediaType: 'video/mp4' },
  ]) {
    const result = { ...execution, artifacts: [image(0), { ...image(1), ...patch }] }
    assert.throws(() => generationGraph(data, result), invalid)
  }
  assert.equal(data.req.canvas.document.media.length, 0)
})
test('音频旁白保留音色和指令，视频保留实际尺寸时长', () => {
  const audio = input('audio', ['text'])
  Object.assign(audio.args, { voice: 'narrator', instructions: '轻声' })
  const clip = {
    assetId: 'record',
    versionId: 'v1',
    digest: 'b'.repeat(64),
    mediaType: 'audio/mpeg',
    byteSize: 2000,
    durationMs: 5400,
  }
  const sound = generationGraph(audio, { ...execution, artifacts: [clip] }).afterDocument
  const meta = sound.nodes.at(-1)!.metadata
  assert.equal(meta.audioVoice, 'narrator')
  assert.equal(meta.audioInstructions, '轻声')
  assert.equal(meta.prompt, audio.args.prompt)
  assert.equal(meta.durationMs, 5400)
  assert.match(sound.media[0]!.path, /\.mp3$/)
  assert.throws(() => generationGraph(audio, { ...execution, artifacts: [{ ...clip, durationMs: 0 }] }), {
    code: 'ASSISTANT_INVOCATION_FAILED',
  })
  const movie = { ...image(0), mediaType: 'video/mp4', durationMs: 4200 }
  const video = generationGraph(input('video'), { ...execution, artifacts: [movie] }).afterDocument
  assert.equal(video.nodes.at(-1)?.metadata.durationMs, 4200)
  assert.equal(video.nodes.at(-1)?.metadata.naturalHeight, 25)
  assert.equal(video.media[0]?.mimeType, 'video/mp4')
})
const illegal = { code: 'ASSISTANT_ILLEGAL_STRUCTURE' }
test('预演与写回都拒绝缺失、重复、不相容、歧义和无授权的来源', () => {
  for (const ids of [['other'], ['text', 'text'], ['unknown']]) {
    const data = input('image', ids)
    data.req.allowedNodeIds.push('unknown')
    assert.throws(() => validateGenerationGraph(data), illegal)
    assert.throws(() => generationGraph(data, null), illegal)
  }
  const data = input('image', ['b'])
  data.req.name = 'edit_image'
  const source = data.req.canvas.document.nodes.find((n) => n.id === 'b')!
  for (const ports of [
    [],
    [{ id: 'out', direction: 'output', mediaType: 'audio' }],
    [
      { id: 'one', direction: 'output', mediaType: 'image' },
      { id: 'two', direction: 'output', mediaType: 'image' },
    ],
  ]) {
    Object.assign(source, { ports })
    assert.throws(() => validateGenerationGraph(data), illegal)
    assert.throws(() => generationGraph(data, null), illegal)
  }
  const denied = input('video', ['a'])
  denied.req.allowedNodeIds = []
  assert.throws(() => validateGenerationGraph(denied), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
  const stale = input()
  stale.req.expectedVersion++
  assert.throws(() => validateGenerationGraph(stale), { code: 'ASSISTANT_CHANGE_STALE' })
  const missing = input()
  Reflect.deleteProperty(missing.req, 'grantId')
  assert.throws(() => validateGenerationGraph(missing), { code: 'ASSISTANT_TARGET_FORBIDDEN' })
})
test('预演校验整批输出位置、媒体存储键及剩余容量，不能截断', () => {
  for (const count of [0, -1, 1.5, 11]) {
    const data = input()
    data.args.count = count
    assert.throws(() => validateGenerationGraph(data), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  }
  const data = input('image', ['a'])
  data.args.count = 2
  const full = generationGraph(data, execution).afterDocument
  const doc = data.req.canvas.document
  const second = full.media[1]!
  doc.media.push({ ...second, path: 'media/occupied.png' })
  assert.throws(() => validateGenerationGraph(data), illegal)
  assert.throws(() => generationGraph(data, execution), illegal)
  doc.media.pop()
  doc.media.push({ ...second, storageKey: 'image:other' })
  assert.throws(() => validateGenerationGraph(data), illegal)
  doc.media.pop()
  doc.nodes.push({ ...full.nodes.at(-1)!, metadata: {} })
  assert.throws(() => validateGenerationGraph(data), illegal)
  doc.nodes.pop()
  doc.nodes[0]!.metadata.content = '文'.repeat(350000)
  assert.throws(() => validateGenerationGraph(data), illegal)
  assert.throws(() => generationGraph(data, execution), illegal)
})
test('拒绝错误工具类型、空编辑来源、失效计量号，保留原图快照', () => {
  const data = input()
  const one = { ...execution, artifacts: [image(0)] }
  assert.throws(() => generationGraph(data, { ...one, usageId: 'bad\0usage' }), {
    code: 'ASSISTANT_INVOCATION_FAILED',
  })
  data.req.name = 'generate_audio'
  assert.throws(() => validateGenerationGraph(data), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  data.req.name = 'edit_image'
  assert.throws(() => validateGenerationGraph(data), { code: 'ASSISTANT_TOOL_ARGUMENTS_INVALID' })
  data.args.sourceNodeIds = ['a']
  const graph = generationGraph(data, one)
  const meta = graph.afterDocument.nodes.at(-1)!.metadata
  assert.equal(meta.generationTool, 'edit_image')
  assert.equal(meta.provider, 'test')
  assert.equal(meta.count, 1)
  assert.equal(meta.generationUsageId, 'usage_1')
  graph.afterDocument.nodes[0]!.title = '改投影'
  assert.equal(graph.beforeDocument.nodes[0]?.title, 'text')
  assert.equal(data.req.canvas.document.nodes[0]?.title, 'text')
})
