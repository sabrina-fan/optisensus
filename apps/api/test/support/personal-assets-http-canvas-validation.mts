import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { CanvasDocument } from '../../src/canvas/index.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, deleteCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  bindingOf,
  canvasNode,
  codeOf,
  createEntry,
  groupOf,
  hasCanvasPersonalHold,
  listedEntry,
  previewMedia,
  projectAssetCount,
  projectReference,
  saveDocument,
  savedCanvas,
  type AssetBinding,
  type Group,
  type ImportDeclaration,
} from './personal-assets-http-canvas-shared.mts'
import {
  requestPersonal,
  syntheticPng,
  type IcWorkspace,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'

type ValidationAttempt = {
  document: CanvasDocument
  imports?: ImportDeclaration[]
  status: number
  code: string
}

type ValidationFixture = {
  group: Group
  canvas: CanvasProjectView
  saved: CanvasProjectView
  text: PersonalAssetEntryView
  image: PersonalAssetEntryView
  storedImage: CanvasProjectView['document']['nodes'][number]
  projectBinding: AssetBinding
  personalReference: PersonalAssetEntryView['references'][number]
  png: Buffer
}

async function createValidationFixture(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<ValidationFixture> {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name: '个人素材校验与删除' })
  const text = await createEntry(ctx, workspace, {
    kind: 'text',
    title: '可删除关联的文字素材',
    content: '独立画布文本节点内容',
  })
  const png = syntheticPng(41, 220)
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '可删除关联的图片素材',
    fileName: 'owned-image.png',
    contentType: 'image/png',
    contentBase64: png.toString('base64'),
  })
  const textNode = canvasNode('text', text.title, 80)
  const imageNode = canvasNode('image', image.title, 420)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [textNode, imageNode] },
      imports: [
        { nodeId: textNode.id, entryId: text.id, requestId: randomUUID() },
        { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
      ],
    }),
  )
  assert.equal(saved.version, 2)
  const storedImage = saved.document.nodes.find((node) => node.id === imageNode.id)!
  const projectBinding = bindingOf(storedImage)
  const personalReference = (await listedEntry(ctx, group, image.id))!.references[0]!
  assert.equal(personalReference.assetVersionId, image.assetVersionId)
  assert.equal(personalReference.target, `canvas:${canvas.id}:node:${imageNode.id}`)
  assert.equal(env.platform.isHeld(image.assetVersionId!, `personal-entry:${image.id}`), true)
  assert.equal(env.platform.isHeld(image.assetVersionId!, `personal-ref:${personalReference.id}`), true)
  assert.equal(hasCanvasPersonalHold(env.platform, projectBinding.versionId, canvas.id, storedImage.id), true)
  return { group, canvas, saved, text, image, storedImage, projectBinding, personalReference, png }
}

function validationAttempts(
  saved: CanvasProjectView,
  text: PersonalAssetEntryView,
  image: PersonalAssetEntryView,
  storedImage: CanvasProjectView['document']['nodes'][number],
): ValidationAttempt[] {
  const badMetadata = canvasNode('image', '伪造元数据', 900)
  badMetadata.metadata = { forged: true }
  const fakePublic = canvasNode('image', '伪造导入记录', 900)
  fakePublic.metadata = { importRequestId: randomUUID() }
  const forgedStorage = canvasNode('image', '伪造个人存储键', 900)
  forgedStorage.metadata = { storageKey: `canvas-personal:${randomUUID()}` }
  const mismatched = canvasNode('image', '类型不匹配', 900)
  const malformedRequest = canvasNode('text', '非法请求标识', 900)
  const duplicateRequestId = randomUUID()
  const duplicateOne = canvasNode('text', '重复请求一', 900)
  const duplicateTwo = canvasNode('text', '重复请求二', 1240)
  const append = (...nodes: CanvasDocument['nodes']) => ({
    ...saved.document,
    nodes: [...saved.document.nodes, ...nodes],
  })
  return [
    {
      document: append(badMetadata),
      imports: [{ nodeId: badMetadata.id, entryId: image.id, requestId: randomUUID() }],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: append(mismatched),
      imports: [{ nodeId: mismatched.id, entryId: text.id, requestId: randomUUID() }],
      status: 400,
      code: 'PERSONAL_ASSET_INVALID_INPUT',
    },
    { document: append(fakePublic), status: 400, code: 'INVALID_CANVAS_INPUT' },
    { document: append(forgedStorage), status: 400, code: 'INVALID_CANVAS_DOCUMENT' },
    {
      document: saved.document,
      imports: [{ nodeId: storedImage.id, entryId: image.id, requestId: randomUUID() }],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: append(malformedRequest),
      imports: [{ nodeId: malformedRequest.id, entryId: text.id, requestId: 'not-a-uuid' }],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
    {
      document: append(duplicateOne, duplicateTwo),
      imports: [
        { nodeId: duplicateOne.id, entryId: text.id, requestId: duplicateRequestId },
        { nodeId: duplicateTwo.id, entryId: text.id, requestId: duplicateRequestId },
      ],
      status: 400,
      code: 'INVALID_CANVAS_INPUT',
    },
  ]
}

async function assertRejectedAttempts(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: ValidationFixture,
  attempts: ValidationAttempt[],
): Promise<void> {
  for (const attempt of attempts) {
    const rejected = await saveDocument(ctx, {
      group: fixture.group,
      canvasId: fixture.canvas.id,
      expectedVersion: fixture.saved.version,
      document: attempt.document,
      ...(attempt.imports ? { imports: attempt.imports } : {}),
    })
    assert.equal(rejected.status, attempt.status, rejected.text)
    assert.equal(codeOf(rejected), attempt.code)
  }
  assert.deepEqual(await openCanvas(ctx, fixture.group, fixture.canvas.id), fixture.saved)
  assert.equal(await projectAssetCount(env, fixture.group, fixture.canvas.id), 1)
}

async function assertPersonalDeletion(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: ValidationFixture,
): Promise<void> {
  const removed = await requestPersonal(
    ctx,
    fixture.group.account.cookie,
    fixture.group.workspaceId,
    `/entries/${fixture.image.id}/delete`,
    { body: {} },
  )
  assert.equal(removed.status, 200, removed.text)
  assert.deepEqual((removed.body as { outbox: { pending: number } }).outbox.pending, 0)
  assert.equal(await listedEntry(ctx, fixture.group, fixture.image.id), undefined)
  assert.equal(
    env.platform.isHeld(fixture.image.assetVersionId!, `personal-entry:${fixture.image.id}`),
    false,
  )
  assert.equal(
    env.platform.isHeld(fixture.image.assetVersionId!, `personal-ref:${fixture.personalReference.id}`),
    false,
  )
  assert.equal(
    hasCanvasPersonalHold(
      env.platform,
      fixture.projectBinding.versionId,
      fixture.canvas.id,
      fixture.storedImage.id,
    ),
    true,
  )
  assert.equal(
    (await projectReference(env, fixture.group, fixture.canvas.id, fixture.projectBinding))?.state,
    'active',
  )
  assert.deepEqual(await openCanvas(ctx, fixture.group, fixture.canvas.id), fixture.saved)
  const preview = await previewMedia(ctx, fixture.group, fixture.saved, fixture.storedImage.id)
  assert.equal(preview.status, 200, preview.text)
  assert.deepEqual(preview.bytes, fixture.png)
}

export async function runCanvasValidationAndDeleteScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const fixture = await createValidationFixture(ctx, env, workspace)
  await assertRejectedAttempts(
    ctx,
    env,
    fixture,
    validationAttempts(fixture.saved, fixture.text, fixture.image, fixture.storedImage),
  )
  await assertPersonalDeletion(ctx, env, fixture)
  const deleted = await deleteCanvas(ctx, fixture.group, {
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.saved.version,
  })
  assert.equal(deleted.status, 'deleted')
  assert.equal(
    (await projectReference(env, fixture.group, fixture.canvas.id, fixture.projectBinding))?.state,
    'released',
  )
  assert.equal(
    hasCanvasPersonalHold(
      env.platform,
      fixture.projectBinding.versionId,
      fixture.canvas.id,
      fixture.storedImage.id,
    ),
    false,
  )
  assert.deepEqual((await listedEntry(ctx, fixture.group, fixture.text.id))?.references, [])
}
