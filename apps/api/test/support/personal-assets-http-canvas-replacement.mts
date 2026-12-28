import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  bindingOf,
  canvasNode,
  createEntry,
  groupOf,
  hasCanvasPersonalHold,
  listedEntry,
  mediaCopies,
  projectReference,
  saveDocument,
  savedCanvas,
  type AssetBinding,
  type Group,
} from './personal-assets-http-canvas-shared.mts'
import { syntheticPng, type IcWorkspace } from './personal-assets-http-setup.mts'

type ReplacementFixture = {
  group: Group
  canvas: CanvasProjectView
  imageEntryId: string
  audioEntryId: string
  saved: CanvasProjectView
  storedImage: CanvasProjectView['document']['nodes'][number]
  storedAudio: CanvasProjectView['document']['nodes'][number]
  imageNodeId: string
  audioNodeId: string
  imageBinding: AssetBinding
  audioBinding: AssetBinding
}

async function createReplacementFixture(
  ctx: FlowContext,
  workspace: IcWorkspace,
): Promise<ReplacementFixture> {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name: '共享引用替换保护' })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '共享图片副本',
    fileName: 'shared-copy.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(52, 210).toString('base64'),
  })
  const audio = await createEntry(ctx, workspace, {
    kind: 'audio',
    title: '替换音频副本',
    fileName: 'shared-copy.mp3',
    contentType: 'audio/mpeg',
    contentBase64: Buffer.from('synthetic-audio-shared-copy').toString('base64'),
  })
  const imageNode = canvasNode('image', image.title, 80)
  const audioNode = canvasNode('audio', audio.title, 460)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [imageNode, audioNode] },
      imports: [
        { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
        { nodeId: audioNode.id, entryId: audio.id, requestId: randomUUID() },
      ],
    }),
  )
  const storedImage = saved.document.nodes.find((node) => node.id === imageNode.id)!
  const storedAudio = saved.document.nodes.find((node) => node.id === audioNode.id)!
  return {
    group,
    canvas,
    imageEntryId: image.id,
    audioEntryId: audio.id,
    saved,
    storedImage,
    storedAudio,
    imageNodeId: imageNode.id,
    audioNodeId: audioNode.id,
    imageBinding: bindingOf(storedImage),
    audioBinding: bindingOf(storedAudio),
  }
}

async function assertHeldReferences(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: ReplacementFixture,
  replaced: CanvasProjectView,
): Promise<CanvasProjectView> {
  assert.equal(replaced.version, 3)
  for (const binding of [fixture.imageBinding, fixture.audioBinding]) {
    assert.equal((await projectReference(env, fixture.group, fixture.canvas.id, binding))?.state, 'active')
  }
  assert.equal(
    hasCanvasPersonalHold(
      env.platform,
      fixture.imageBinding.versionId,
      fixture.canvas.id,
      fixture.storedImage.id,
    ),
    true,
  )
  assert.equal(
    hasCanvasPersonalHold(
      env.platform,
      fixture.audioBinding.versionId,
      fixture.canvas.id,
      fixture.storedAudio.id,
    ),
    true,
  )
  assert.equal((await listedEntry(ctx, fixture.group, fixture.imageEntryId))?.references.length, 1)
  assert.deepEqual((await listedEntry(ctx, fixture.group, fixture.audioEntryId))?.references, [])
  return replaced
}

async function assertCopiesRetainSourceReference(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: ReplacementFixture,
  imageCopy: CanvasProjectView['document']['nodes'][number],
  audioReplacement: CanvasProjectView['document']['nodes'][number],
): Promise<{
  replaced: CanvasProjectView
  withoutOriginal: CanvasProjectView
}> {
  const replaced = await assertHeldReferences(
    ctx,
    env,
    fixture,
    savedCanvas(
      await saveDocument(ctx, {
        group: fixture.group,
        canvasId: fixture.canvas.id,
        expectedVersion: fixture.saved.version,
        document: {
          ...fixture.saved.document,
          nodes: [fixture.storedImage, imageCopy, audioReplacement],
        },
      }),
    ),
  )
  const withoutOriginal = savedCanvas(
    await saveDocument(ctx, {
      group: fixture.group,
      canvasId: fixture.canvas.id,
      expectedVersion: replaced.version,
      document: { ...replaced.document, nodes: [imageCopy, audioReplacement] },
    }),
  )
  assert.equal(withoutOriginal.version, 4)
  assert.equal(
    (await projectReference(env, fixture.group, fixture.canvas.id, fixture.imageBinding))?.state,
    'active',
  )
  assert.equal(
    hasCanvasPersonalHold(
      env.platform,
      fixture.imageBinding.versionId,
      fixture.canvas.id,
      fixture.storedImage.id,
    ),
    true,
  )
  assert.deepEqual((await listedEntry(ctx, fixture.group, fixture.imageEntryId))?.references, [])
  return { replaced, withoutOriginal }
}

async function assertClearReleasesLastUse(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  input: {
    fixture: ReplacementFixture
    version: number
    document: CanvasProjectView['document']
    owners: readonly { binding: AssetBinding; nodeId: string }[]
  },
): Promise<void> {
  const { fixture, version, document, owners } = input
  const cleared = savedCanvas(
    await saveDocument(ctx, {
      group: fixture.group,
      canvasId: fixture.canvas.id,
      expectedVersion: version,
      document: { ...document, nodes: [] },
    }),
  )
  assert.equal(cleared.version, 5)
  for (const { binding, nodeId } of owners) {
    assert.equal((await projectReference(env, fixture.group, fixture.canvas.id, binding))?.state, 'released')
    assert.equal(hasCanvasPersonalHold(env.platform, binding.versionId, fixture.canvas.id, nodeId), false)
  }
}

export async function runCanvasReplacementScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const fixture = await createReplacementFixture(ctx, workspace)
  const imageCopy = mediaCopies(fixture.saved.document, fixture.imageNodeId)
  const audioReplacement = mediaCopies(fixture.saved.document, fixture.audioNodeId)
  const { withoutOriginal } = await assertCopiesRetainSourceReference(
    ctx,
    env,
    fixture,
    imageCopy,
    audioReplacement,
  )
  await assertClearReleasesLastUse(ctx, env, {
    fixture,
    version: withoutOriginal.version,
    document: withoutOriginal.document,
    owners: [
      { binding: fixture.imageBinding, nodeId: imageCopy.id },
      { binding: fixture.audioBinding, nodeId: audioReplacement.id },
    ],
  })
}
