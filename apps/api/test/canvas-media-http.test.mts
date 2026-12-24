import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  captureVideoFrame,
  deriveAudioTrack,
  deriveTrimmedMedia,
  deleteCanvasNodes,
  type CanvasDocument,
} from '../src/canvas/index.ts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createActiveAccount, createWorkspace, grantEntitlement } from './support/permissions-http-flow.mts'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import {
  assertCanvasFailure,
  canvasPath,
  createCanvas,
  openCanvas,
  saveCanvasDocument,
  type CanvasProjectView,
} from './support/canvas-http-client.mts'
import { mediaDocument, mediaEntry, mediaNode } from './support/canvas-media-fixture.mts'

let harness: CanvasApiHarness
let ctx: FlowContext

async function createGroup(context: FlowContext, label: string): Promise<SyntheticGroup> {
  const account = await createActiveAccount(context, `ic003-${label}@example.test`, `IC003 ${label}`)
  const workspaceId = await createWorkspace(context, `IC-003 ${label} 空间`, account.email)
  const namespace = await grantEntitlement(context, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace, workbench: 'ic' }
}

function derivedDocument(): CanvasDocument {
  let doc = mediaDocument()
  doc = deriveAudioTrack(doc, {
    sourceNodeId: 'video-1',
    nodeId: 'audio-extract',
    edgeId: 'edge-audio-extract',
    title: 'cuts.mp4 音频.wav',
    media: mediaEntry('audio:extract', 'projects/prj/files/audio_extract.wav', 'audio/wav', 64000, '5'),
  }).document
  doc = deriveTrimmedMedia(doc, {
    kind: 'audio',
    sourceNodeId: 'audio-extract',
    nodeId: 'audio-trim',
    edgeId: 'edge-audio-trim',
    title: 'cuts.mp4 音频 截取.wav',
    media: mediaEntry('audio:trim', 'projects/prj/files/audio_trim.wav', 'audio/wav', 32044, '6'),
    trim: { start: 0.5, end: 1.5 },
    duration: 2,
  }).document
  doc = deriveTrimmedMedia(doc, {
    kind: 'video',
    sourceNodeId: 'video-1',
    nodeId: 'video-trim',
    edgeId: 'edge-video-trim',
    title: 'cuts.mp4 截取.mp4',
    media: mediaEntry('video:trim', 'projects/prj/files/video_trim.mp4', 'video/mp4', 0, '7'),
    trim: { start: 0.5, end: 1.5 },
    duration: 2,
    fps: 30,
  }).document
  doc = captureVideoFrame(doc, {
    sourceNodeId: 'video-1',
    nodeId: 'frame-first',
    edgeId: 'edge-frame-first',
    title: 'cuts.mp4 首帧',
    media: mediaEntry('image:first', 'projects/prj/files/frame_first.png', 'image/png', 1000, '8'),
    frame: 'first',
    duration: 2,
    fps: 30,
    currentTime: 0.75,
  }).document
  doc.nodes.find((node) => node.id === 'audio-extract')!.title = '分离轨道'
  doc.nodes.find((node) => node.id === 'video-trim')!.metadata.simulated = true
  doc.edges.push({
    id: 'edge-config-image',
    fromNodeId: 'config-1',
    fromPortId: 'out',
    toNodeId: 'image-1',
    toPortId: 'in',
  })
  return doc
}

async function saveInvalid(
  context: FlowContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
  document: unknown,
): Promise<void> {
  const response = await context.client.request(`${canvasPath(group, canvas.id)}/document`, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: { expectedVersion: canvas.version, document },
  })
  assertCanvasFailure(response, 400, 'INVALID_CANVAS_DOCUMENT', [canvas.name, canvas.id])
}

test('IC-003 HTTP 保存校验拒绝非法连线且不改写已保存文档', async () => {
  const group = await createGroup(ctx, 'invalid')
  const original = mediaDocument()
  const canvas = await createCanvas(ctx, group, { name: 'IC-003 非法连线', document: original })
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)

  const wrongTarget = mediaDocument()
  wrongTarget.edges.push({
    id: 'edge-bad-audio-image',
    fromNodeId: 'audio-1',
    fromPortId: 'out',
    toNodeId: 'image-1',
    toPortId: 'in',
  })
  await saveInvalid(ctx, group, canvas, wrongTarget)

  const duplicate = mediaDocument()
  duplicate.edges.push({ ...duplicate.edges[0]!, id: 'edge-dup-pair' })
  await saveInvalid(ctx, group, canvas, duplicate)

  const selfLoop = mediaDocument()
  selfLoop.edges.push({
    id: 'edge-self',
    fromNodeId: 'video-1',
    fromPortId: 'out',
    toNodeId: 'video-1',
    toPortId: 'in',
  })
  await saveInvalid(ctx, group, canvas, selfLoop)

  const configLoop = mediaDocument()
  configLoop.edges.push({
    id: 'edge-config-config',
    fromNodeId: 'config-1',
    fromPortId: 'out',
    toNodeId: 'config-1',
    toPortId: 'in',
  })
  await saveInvalid(ctx, group, canvas, configLoop)

  const badMime = mediaDocument()
  badMime.nodes[0]!.metadata.mimeType = 'audio/wav'
  await saveInvalid(ctx, group, canvas, badMime)

  const badPorts = mediaDocument()
  badPorts.nodes[1]!.ports = mediaNode('tmp', 'audio', 'tmp', 'tmp').ports.map((port) => ({
    ...port,
    mediaType: 'image',
  }))
  await saveInvalid(ctx, group, canvas, badPorts)

  const missingMedia = mediaDocument()
  missingMedia.media = missingMedia.media.filter((entry) => entry.storageKey !== 'audio:two')
  await saveInvalid(ctx, group, canvas, missingMedia)

  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
})

async function saveDerived(
  context: FlowContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
): Promise<CanvasProjectView> {
  const derived = derivedDocument()
  const saved = await saveCanvasDocument(context, group, {
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    document: derived,
  })
  assert.equal(saved.version, canvas.version + 1)
  assert.deepEqual(saved.document, derived)
  assert.equal(saved.document.nodes.length, 10)
  assert.equal(saved.document.edges.length, 8)
  assert.equal(saved.document.media.length, 8)
  const videoTrim = saved.document.nodes.find((node) => node.id === 'video-trim')
  assert.deepEqual(videoTrim?.metadata.frameRange, {
    fps: 30,
    firstFrame: 15,
    endFrameExclusive: 45,
    lastFrame: 44,
    frameCount: 30,
  })
  return saved
}

async function deleteSource(
  context: FlowContext,
  group: SyntheticGroup,
  saved: CanvasProjectView,
): Promise<CanvasProjectView> {
  const deletedSource = deleteCanvasNodes(saved.document, ['video-1'])
  assert.deepEqual(deletedSource.deletedMediaKeys, [])
  const afterDelete = await saveCanvasDocument(context, group, {
    canvasId: saved.id,
    expectedVersion: saved.version,
    document: deletedSource.document,
  })
  assert.equal(
    afterDelete.document.nodes.some((node) => node.id === 'video-1'),
    false,
  )
  assert.ok(afterDelete.document.media.some((entry) => entry.storageKey === 'video:one'))
  assert.equal(
    afterDelete.document.nodes.find((node) => node.id === 'audio-extract')?.metadata.sourceStorageKey,
    'video:one',
  )
  assert.notEqual(
    afterDelete.document.nodes.find((node) => node.id === 'video-trim')?.metadata.assetReference,
    undefined,
  )
  return afterDelete
}

async function clearReferences(
  context: FlowContext,
  group: SyntheticGroup,
  reloaded: CanvasProjectView,
): Promise<void> {
  const remaining = reloaded.document.nodes
    .map((node) => node.id)
    .filter((id) =>
      ['audio-1', 'frame-1', 'audio-extract', 'audio-trim', 'video-trim', 'frame-first'].includes(id),
    )
  const cleared = deleteCanvasNodes(reloaded.document, remaining)
  assert.ok(cleared.deletedMediaKeys.includes('video:one'))
  assert.deepEqual(cleared.protectedMediaKeys, [])
  const clearedSaved = await saveCanvasDocument(context, group, {
    canvasId: reloaded.id,
    expectedVersion: reloaded.version,
    document: cleared.document,
  })
  assert.equal(
    clearedSaved.document.media.some((entry) => entry.storageKey === 'video:one'),
    false,
  )
  assert.ok(clearedSaved.document.nodes.some((node) => node.id === 'image-1'))
  assert.deepEqual((await openCanvas(context, group, reloaded.id)).document, clearedSaved.document)
}

test('IC-003 HTTP 保存派生树与引用保护，重启后完整恢复', async () => {
  const group = await createGroup(ctx, 'derived')
  const canvas = await createCanvas(ctx, group, {
    name: 'IC-003 派生裁剪',
    document: mediaDocument(),
  })
  const saved = await saveDerived(ctx, group, canvas)
  const afterDelete = await deleteSource(ctx, group, saved)
  const restored = await harness.restart()
  ctx = restored
  const reloaded = await openCanvas(ctx, group, canvas.id)
  assert.deepEqual(reloaded, afterDelete)
  await clearReferences(ctx, group, reloaded)
})

before(async () => {
  harness = await startCanvasApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})
