import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { CanvasDocument, CanvasNode } from '../../src/canvas/index.ts'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { createCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  listPersonal,
  requestPersonal,
  sha256Hex,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'

type CreateEntryBody = { entry?: PersonalAssetEntryView; receipt?: unknown }

function groupOf(workspace: IcWorkspace) {
  return {
    account: workspace.account,
    workspaceId: workspace.workspaceId,
    namespace: workspace.namespace,
    workbench: 'ic' as const,
  }
}

function canvasDocumentPath(workspaceId: string, canvasId: string): string {
  return `/v1/workbench/workspaces/${workspaceId}/workbenches/ic/canvases/${canvasId}/document`
}

async function createEntry(
  ctx: FlowContext,
  workspace: IcWorkspace,
  body: Record<string, unknown>,
): Promise<PersonalAssetEntryView> {
  const response = await requestPersonal(ctx, workspace.account.cookie, workspace.workspaceId, '/entries', {
    body,
  })
  assert.equal(response.status, 201, response.text)
  const entry = (response.body as CreateEntryBody).entry
  assert.ok(entry)
  return entry
}

function importNode(type: 'text' | 'image' | 'video' | 'audio', title: string, x: number): CanvasNode {
  const size =
    type === 'video'
      ? { width: 416, height: 300 }
      : type === 'audio'
        ? { width: 416, height: 144 }
        : type === 'image'
          ? { width: 288, height: 232 }
          : { width: 288, height: 168 }
  return {
    id: randomUUID(),
    type,
    title,
    position: { x, y: 80 },
    ...size,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ],
    metadata: {},
  }
}

function mediaReference(node: CanvasNode): {
  assetId: string
  referenceId: string
  versionLinkId: string
  versionId: string
} {
  const value = node.metadata.assetReference
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  const { assetId, referenceId, versionLinkId, versionId } = value as Record<string, unknown>
  assert.ok(typeof assetId === 'string')
  assert.ok(typeof referenceId === 'string')
  assert.ok(typeof versionLinkId === 'string')
  assert.ok(typeof versionId === 'string')
  return { assetId, referenceId, versionLinkId, versionId }
}

function hasCanvasPersonalHold(
  platform: AssetsPlatformStub,
  versionId: string,
  canvasId: string,
  nodeId: string,
): boolean {
  const prefix = `canvas-personal:${canvasId}:${nodeId}:`
  return platform
    .activeHolds(versionId)
    .some((holderId) => holderId.startsWith(prefix) && /^[0-9a-f]{8}$/.test(holderId.slice(prefix.length)))
}

export async function runCanvasInsertScenario(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name: '个人素材插入画布' })
  const imageBytes = syntheticPng(29, 180)
  const videoBytes = Buffer.from('synthetic-personal-video-for-canvas-import')
  const audioBytes = Buffer.from('synthetic-personal-audio-for-canvas-import')
  const text = await createEntry(ctx, workspace, {
    kind: 'text',
    title: '个人提示词',
    content: '清晨湖边的栈道与薄雾',
  })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '个人参考图',
    fileName: 'personal-image.png',
    contentType: 'image/png',
    contentBase64: imageBytes.toString('base64'),
    width: 320,
    height: 180,
  })
  const video = await createEntry(ctx, workspace, {
    kind: 'video',
    title: '个人视频',
    fileName: 'personal-video.webm',
    contentType: 'video/webm',
    contentBase64: videoBytes.toString('base64'),
    durationMs: 2000,
  })
  const audio = await createEntry(ctx, workspace, {
    kind: 'audio',
    title: '个人音频',
    fileName: 'personal-audio.mp3',
    contentType: 'audio/mpeg',
    contentBase64: audioBytes.toString('base64'),
    durationMs: 1200,
  })

  const nodes = [
    importNode('text', text.title, 80),
    importNode('image', image.title, 420),
    importNode('video', video.title, 760),
    importNode('audio', audio.title, 1100),
  ]
  const imports = [
    { nodeId: nodes[0]!.id, entryId: text.id, requestId: randomUUID() },
    { nodeId: nodes[1]!.id, entryId: image.id, requestId: randomUUID() },
    { nodeId: nodes[2]!.id, entryId: video.id, requestId: randomUUID() },
    { nodeId: nodes[3]!.id, entryId: audio.id, requestId: randomUUID() },
  ]
  const response = await ctx.client.request(canvasDocumentPath(workspace.workspaceId, canvas.id), {
    method: 'PUT',
    cookie: workspace.account.cookie,
    body: {
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes },
      imports,
    },
  })
  assert.equal(response.status, 200, response.text)
  const saved = (response.body as { canvas?: CanvasProjectView }).canvas
  assert.ok(saved)
  assert.equal(saved.version, canvas.version + 1)
  assert.equal(saved.document.nodes.length, 4)
  assert.equal(saved.document.media.length, 3)

  const serialized = JSON.stringify(saved.document)
  for (const entry of [text, image, video, audio]) assert.ok(!serialized.includes(entry.id))
  const textNode = saved.document.nodes.find((node) => node.id === nodes[0]!.id)!
  assert.equal(textNode.metadata.content, '清晨湖边的栈道与薄雾')
  assert.equal(textNode.metadata.importRequestId, imports[0]!.requestId)
  for (const [index, entry] of [image, video, audio].entries()) {
    const node: CanvasNode = saved.document.nodes.find((candidate) => candidate.id === nodes[index + 1]!.id)!
    const reference = mediaReference(node)
    assert.equal(node.metadata.importRequestId, imports[index + 1]!.requestId)
    const storageKey = node.metadata.storageKey
    assert.ok(typeof storageKey === 'string')
    assert.notEqual(reference.versionId, entry.assetVersionId)
    assert.ok(reference.assetId && reference.referenceId && reference.versionLinkId && reference.versionId)
    const media: CanvasDocument['media'][number] | undefined = saved.document.media.find(
      (item) => item.storageKey === storageKey,
    )
    assert.ok(media)
    assert.equal(media.sha256, entry.file?.sha256)
    assert.equal(media.bytes, entry.file?.byteSize)
    assert.equal(hasCanvasPersonalHold(platform, reference.versionId, canvas.id, node.id), true)
  }
  assert.equal(
    saved.document.media.find((item) => item.mimeType === 'image/png')?.sha256,
    sha256Hex(imageBytes),
  )
  assert.equal(
    saved.document.media.find((item) => item.mimeType === 'video/webm')?.sha256,
    sha256Hex(videoBytes),
  )
  assert.equal(
    saved.document.media.find((item) => item.mimeType === 'audio/mpeg')?.sha256,
    sha256Hex(audioBytes),
  )

  for (const [index, entry] of [text, image, video, audio].entries()) {
    const listed = await listPersonal(ctx, workspace.account.cookie, workspace.workspaceId)
    const current = listed.entries.find((candidate) => candidate.id === entry.id)!
    assert.deepEqual(
      current.references.map((reference) => reference.target),
      [`canvas:${canvas.id}:node:${nodes[index]!.id}`],
    )
  }

  const reopened = await openCanvas(ctx, group, canvas.id)
  assert.deepEqual(reopened.document, saved.document)

  for (const target of ['canvas:absent-node', `canvas:${canvas.id}:node:absent-node`]) {
    const fake = await requestPersonal(
      ctx,
      workspace.account.cookie,
      workspace.workspaceId,
      `/entries/${image.id}/references`,
      { body: { target } },
    )
    assert.equal(fake.status, 400, fake.text)
    assert.equal((fake.body as { code: string }).code, 'PERSONAL_ASSET_INVALID_INPUT')
  }
}
