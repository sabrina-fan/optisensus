import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { CanvasNode } from '../../src/canvas/index.ts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  bindingOf,
  canvasNode,
  createEntry,
  groupOf,
  listedEntry,
  saveDocument,
  savedCanvas,
  type Group,
  type ImportDeclaration,
} from './personal-assets-http-canvas-shared.mts'
import {
  requestPersonal,
  sha256Hex,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'

type InsertEntries = {
  text: PersonalAssetEntryView
  image: PersonalAssetEntryView
  video: PersonalAssetEntryView
  audio: PersonalAssetEntryView
  imageBytes: Buffer
  videoBytes: Buffer
  audioBytes: Buffer
}

type InsertFixture = {
  group: Group
  canvas: CanvasProjectView
  entries: InsertEntries
  nodes: CanvasNode[]
  imports: ImportDeclaration[]
  saved: CanvasProjectView
}

async function createInsertEntries(ctx: FlowContext, workspace: IcWorkspace): Promise<InsertEntries> {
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
  return { text, image, video, audio, imageBytes, videoBytes, audioBytes }
}

async function createInsertFixture(ctx: FlowContext, workspace: IcWorkspace): Promise<InsertFixture> {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name: '个人素材插入画布' })
  const entries = await createInsertEntries(ctx, workspace)
  const nodes = [
    canvasNode('text', entries.text.title, 80),
    canvasNode('image', entries.image.title, 420),
    canvasNode('video', entries.video.title, 760),
    canvasNode('audio', entries.audio.title, 1100),
  ]
  const entriesInOrder = [entries.text, entries.image, entries.video, entries.audio]
  const imports = nodes.map((node, index) => ({
    nodeId: node.id,
    entryId: entriesInOrder[index]!.id,
    requestId: randomUUID(),
  }))
  const saved = savedCanvas(
    await saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes },
      imports,
    }),
  )
  assert.equal(saved.version, canvas.version + 1)
  assert.equal(saved.document.nodes.length, 4)
  assert.equal(saved.document.media.length, 3)
  return { group, canvas, entries, nodes, imports, saved }
}

function assertStoredNodes(fixture: InsertFixture, platform: AssetsPlatformStub): void {
  const serialized = JSON.stringify(fixture.saved.document)
  const entriesInOrder = [
    fixture.entries.text,
    fixture.entries.image,
    fixture.entries.video,
    fixture.entries.audio,
  ]
  for (const entry of entriesInOrder) assert.ok(!serialized.includes(entry.id))
  const textNode = fixture.saved.document.nodes.find((node) => node.id === fixture.nodes[0]!.id)!
  assert.equal(textNode.metadata.content, '清晨湖边的栈道与薄雾')
  assert.equal(textNode.metadata.importRequestId, fixture.imports[0]!.requestId)
  for (const [index, entry] of entriesInOrder.slice(1).entries()) {
    const node = fixture.saved.document.nodes.find(
      (candidate) => candidate.id === fixture.nodes[index + 1]!.id,
    )!
    const reference = bindingOf(node)
    assert.equal(node.metadata.importRequestId, fixture.imports[index + 1]!.requestId)
    const storageKey = node.metadata.storageKey
    assert.ok(typeof storageKey === 'string')
    assert.notEqual(reference.versionId, entry.assetVersionId)
    assert.ok(reference.assetId && reference.referenceId && reference.versionLinkId && reference.versionId)
    const media = fixture.saved.document.media.find((item) => item.storageKey === storageKey)
    assert.ok(media)
    assert.equal(media.sha256, entry.file?.sha256)
    assert.equal(media.bytes, entry.file?.byteSize)
    assert.equal(
      platform.isHeld(reference.versionId, `canvas-personal:${fixture.canvas.id}:${node.id}`),
      true,
    )
  }
}

async function assertMediaHashesAndReferences(ctx: FlowContext, fixture: InsertFixture): Promise<void> {
  assert.equal(
    fixture.saved.document.media.find((item) => item.mimeType === 'image/png')?.sha256,
    sha256Hex(fixture.entries.imageBytes),
  )
  assert.equal(
    fixture.saved.document.media.find((item) => item.mimeType === 'video/webm')?.sha256,
    sha256Hex(fixture.entries.videoBytes),
  )
  assert.equal(
    fixture.saved.document.media.find((item) => item.mimeType === 'audio/mpeg')?.sha256,
    sha256Hex(fixture.entries.audioBytes),
  )
  const entriesInOrder = [
    fixture.entries.text,
    fixture.entries.image,
    fixture.entries.video,
    fixture.entries.audio,
  ]
  for (const [index, entry] of entriesInOrder.entries()) {
    const listed = await listedEntry(ctx, fixture.group, entry.id)
    assert.deepEqual(
      listed?.references.map((reference) => reference.target),
      [`canvas:${fixture.canvas.id}:node:${fixture.nodes[index]!.id}`],
    )
  }
  assert.deepEqual(await openCanvas(ctx, fixture.group, fixture.canvas.id), fixture.saved)
}

async function assertForeignReferencesRejected(ctx: FlowContext, fixture: InsertFixture): Promise<void> {
  for (const target of ['canvas:absent-node', `canvas:${fixture.canvas.id}:node:absent-node`]) {
    const fake = await requestPersonal(
      ctx,
      fixture.group.account.cookie,
      fixture.group.workspaceId,
      `/entries/${fixture.entries.image.id}/references`,
      { body: { target } },
    )
    assert.equal(fake.status, 400, fake.text)
    assert.equal((fake.body as { code: string }).code, 'PERSONAL_ASSET_INVALID_INPUT')
  }
}

export async function runCanvasInsertScenario(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<void> {
  const fixture = await createInsertFixture(ctx, workspace)
  assertStoredNodes(fixture, platform)
  await assertMediaHashesAndReferences(ctx, fixture)
  await assertForeignReferencesRejected(ctx, fixture)
}
