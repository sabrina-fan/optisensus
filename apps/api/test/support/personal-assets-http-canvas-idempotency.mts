import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { CanvasDocument } from '../../src/canvas/index.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { acceptInvitation, createActiveAccount, inviteMember } from './permissions-http-flow.mts'
import { copyCanvas, createCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  bindingOf,
  canvasNode,
  codeOf,
  createEntry,
  groupOf,
  hasCanvasPersonalHold,
  listedEntry,
  projectAssetCount,
  saveDocument,
  savedCanvas,
  type Group,
  type ImportDeclaration,
} from './personal-assets-http-canvas-shared.mts'
import { requestPersonal, syntheticPng, type IcWorkspace } from './personal-assets-http-setup.mts'

type IdempotencyFixture = {
  group: Group
  canvas: CanvasProjectView
  textEntryId: string
  imageEntryId: string
  textNodeId: string
  imageNodeId: string
  document: CanvasDocument
  imports: ImportDeclaration[]
}

async function createIdempotencyFixture(
  ctx: FlowContext,
  workspace: IcWorkspace,
): Promise<IdempotencyFixture> {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name: '并发插入幂等' })
  const text = await createEntry(ctx, workspace, {
    kind: 'text',
    title: '幂等文字',
    content: '并发保存只写一次',
  })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '幂等图片',
    fileName: 'idempotent.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(74, 240).toString('base64'),
  })
  const textNode = canvasNode('text', text.title, 80)
  const imageNode = canvasNode('image', image.title, 430)
  return {
    group,
    canvas,
    textEntryId: text.id,
    imageEntryId: image.id,
    textNodeId: textNode.id,
    imageNodeId: imageNode.id,
    document: { ...canvas.document, nodes: [textNode, imageNode] },
    imports: [
      { nodeId: textNode.id, entryId: text.id, requestId: randomUUID() },
      { nodeId: imageNode.id, entryId: image.id, requestId: randomUUID() },
    ],
  }
}

function importRequest(fixture: IdempotencyFixture) {
  return {
    group: fixture.group,
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.canvas.version,
    document: fixture.document,
    imports: fixture.imports,
  }
}

async function assertConcurrentWritesAreIdempotent(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: IdempotencyFixture,
): Promise<CanvasProjectView> {
  const request = importRequest(fixture)
  const [first, second] = await Promise.all([saveDocument(ctx, request), saveDocument(ctx, request)])
  const firstSaved = savedCanvas(first)
  const secondSaved = savedCanvas(second)
  assert.equal(firstSaved.version, 2)
  assert.equal(secondSaved.version, 2)
  assert.deepEqual(firstSaved.document, secondSaved.document)
  assert.equal(firstSaved.document.media.length, 1)
  assert.equal(await projectAssetCount(env, fixture.group, fixture.canvas.id), 1)
  assert.equal((await listedEntry(ctx, fixture.group, fixture.textEntryId))?.references.length, 1)
  assert.equal((await listedEntry(ctx, fixture.group, fixture.imageEntryId))?.references.length, 1)
  const storedImage = firstSaved.document.nodes.find((node) => node.id === fixture.imageNodeId)!
  const binding = bindingOf(storedImage)
  assert.equal(
    hasCanvasPersonalHold(env.platform, binding.versionId, fixture.canvas.id, storedImage.id),
    true,
  )
  assert.equal(env.platform.activeHolds(binding.versionId).length, 1)
  const requestCount = env.platform.requests.length
  const replay = savedCanvas(await saveDocument(ctx, request))
  assert.deepEqual(replay, firstSaved)
  assert.equal(env.platform.requests.length, requestCount)
  assert.equal(await projectAssetCount(env, fixture.group, fixture.canvas.id), 1)
  return firstSaved
}

async function assertReplayIdentity(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  fixture: IdempotencyFixture,
  saved: CanvasProjectView,
): Promise<void> {
  const member = await createActiveAccount(ctx, 'ic011-replay@example.test', '画布重试协作者')
  const invitation = await inviteMember(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    member.email,
    'member',
  )
  await acceptInvitation(ctx, member.cookie, invitation)
  const other = await createIdempotencyFixture(ctx, workspace)
  const request = importRequest(fixture)
  const count = env.platform.requests.length
  const responses = []
  for (const [position, replacement] of other.imports.entries()) {
    const imports = fixture.imports.map((item, index) =>
      index === position ? { ...item, entryId: replacement.entryId } : item,
    )
    responses.push(await saveDocument(ctx, { ...request, imports }))
  }
  responses.push(await saveDocument(ctx, { ...request, group: groupOf(workspace, member) }))
  assert.deepEqual(
    responses.map((response) => response.status),
    [412, 412, 412],
  )
  for (const response of responses) assert.equal(codeOf(response), 'CANVAS_VERSION_CONFLICT')
  assert.equal(env.platform.requests.length, count)
  assert.deepEqual(await openCanvas(ctx, fixture.group, fixture.canvas.id), saved)
  await assertReceiptLifetime(ctx, env, other, fixture.textEntryId)
}

async function assertReceiptLifetime(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: IdempotencyFixture,
  manualEntryId: string,
): Promise<void> {
  const { group, canvas, imports } = fixture
  const request = importRequest(fixture)
  const saved = savedCanvas(await saveDocument(ctx, request))
  assert.equal('importIdentityDigest' in saved, false)
  for (const { entryId } of imports) {
    assert.equal(JSON.stringify(saved.document).includes(entryId), false)
    const removed = await requestPersonal(
      ctx,
      group.account.cookie,
      group.workspaceId,
      `/entries/${entryId}/delete`,
      { body: {} },
    )
    assert.equal(removed.status, 200, removed.text)
    assert.equal(await listedEntry(ctx, group, entryId), undefined)
  }
  const linked = await requestPersonal(
    ctx,
    group.account.cookie,
    group.workspaceId,
    `/entries/${manualEntryId}/references`,
    { body: { target: `canvas:${canvas.id}:node:${fixture.textNodeId}` } },
  )
  assert.equal(linked.status, 201, linked.text)
  const count = env.platform.requests.length
  const forged = await saveDocument(ctx, {
    ...request,
    imports: imports.map((item) =>
      item.nodeId === fixture.textNodeId ? { ...item, entryId: manualEntryId } : item,
    ),
  })
  assert.equal(forged.status, 412, forged.text)
  assert.equal(codeOf(forged), 'CANVAS_VERSION_CONFLICT')
  assert.deepEqual(savedCanvas(await saveDocument(ctx, request)), saved)
  assert.deepEqual(
    savedCanvas(await saveDocument(ctx, { ...request, imports: [...imports].reverse() })),
    saved,
  )
  assert.equal(env.platform.requests.length, count)
  assert.equal(await projectAssetCount(env, group, canvas.id), 1)
  await assertOrdinarySaveInvalidatesReceipt(ctx, fixture, saved)
}

async function assertOrdinarySaveInvalidatesReceipt(
  ctx: FlowContext,
  fixture: IdempotencyFixture,
  saved: CanvasProjectView,
): Promise<void> {
  const { group, canvas } = fixture
  const request = importRequest(fixture)
  const next = savedCanvas(
    await saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: saved.version,
      document: saved.document,
    }),
  )
  assert.equal(next.version, saved.version + 1)
  assert.deepEqual(next.document, saved.document)
  const stale = await saveDocument(ctx, { ...request, expectedVersion: saved.version })
  assert.equal(stale.status, 412, stale.text)
  assert.equal(codeOf(stale), 'CANVAS_VERSION_CONFLICT')
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), next)
}

async function assertVersionConflicts(ctx: FlowContext, fixture: IdempotencyFixture): Promise<void> {
  const changedTitle = {
    ...fixture.document,
    nodes: fixture.document.nodes.map((node) =>
      node.id === fixture.imageNodeId ? { ...node, title: '并发后篡改标题' } : node,
    ),
  }
  const conflict = await saveDocument(ctx, {
    group: fixture.group,
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.canvas.version,
    document: changedTitle,
    imports: fixture.imports,
  })
  assert.equal(conflict.status, 412, conflict.text)
  assert.equal(codeOf(conflict), 'CANVAS_VERSION_CONFLICT')
  const changedRequest = fixture.imports.map((item, index) =>
    index === 1 ? { ...item, requestId: randomUUID() } : item,
  )
  const requestConflict = await saveDocument(ctx, {
    group: fixture.group,
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.canvas.version,
    document: fixture.document,
    imports: changedRequest,
  })
  assert.equal(requestConflict.status, 412, requestConflict.text)
  assert.equal(codeOf(requestConflict), 'CANVAS_VERSION_CONFLICT')
}

async function assertCopyAndConcurrentEdits(
  ctx: FlowContext,
  { group, canvas }: IdempotencyFixture,
  firstSaved: CanvasProjectView,
): Promise<void> {
  const beforeCopy = await openCanvas(ctx, group, canvas.id)
  assert.equal(beforeCopy.updatedAt, firstSaved.updatedAt)
  const copied = await copyCanvas(ctx, group, {
    canvasId: canvas.id,
    expectedVersion: beforeCopy.version,
    name: '并发插入幂等副本',
  })
  assert.notEqual(copied.id, canvas.id)
  assert.equal('importIdentityDigest' in copied, false)
  const afterCopy = await openCanvas(ctx, group, canvas.id)
  assert.equal(afterCopy.updatedAt, beforeCopy.updatedAt)
  assert.equal(afterCopy.version, beforeCopy.version)

  const movedDocument = (x: number) => ({
    ...afterCopy.document,
    nodes: afterCopy.document.nodes.map((node, index) =>
      index === 0 ? { ...node, position: { ...node.position, x } } : node,
    ),
  })
  const [writeA, writeB] = await Promise.all([
    saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: afterCopy.version,
      document: movedDocument(120),
    }),
    saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: afterCopy.version,
      document: movedDocument(240),
    }),
  ])
  const winnerResponse = writeA.status === 200 ? writeA : writeB
  const loserResponse = writeA.status === 200 ? writeB : writeA
  const winner = savedCanvas(winnerResponse)
  assert.equal(loserResponse.status, 412, loserResponse.text)
  assert.equal(codeOf(loserResponse), 'CANVAS_VERSION_CONFLICT')
  const afterConcurrent = await openCanvas(ctx, group, canvas.id)
  assert.equal(afterConcurrent.version, winner.version)
  assert.equal(afterConcurrent.updatedAt, winner.updatedAt)
  assert.deepEqual(afterConcurrent.document, winner.document)
}

async function assertForgedImportDoesNotLeakBeforeValidSave(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: IdempotencyFixture,
): Promise<void> {
  const guardCanvas = await createCanvas(ctx, fixture.group, { name: '导入防护' })
  const guardNode = canvasNode('image', '被拒绝的导入', 80)
  const guardDocument = { ...guardCanvas.document, nodes: [guardNode] }
  const guardImports = [{ nodeId: guardNode.id, entryId: fixture.imageEntryId, requestId: randomUUID() }]
  const forged = canvasNode('image', '伪造节点', 430)
  forged.metadata = { importRequestId: randomUUID() }
  const forgedResponse = await saveDocument(ctx, {
    group: fixture.group,
    canvasId: guardCanvas.id,
    expectedVersion: guardCanvas.version,
    document: { ...guardCanvas.document, nodes: [guardNode, forged] },
    imports: guardImports,
  })
  assert.equal(forgedResponse.status, 400, forgedResponse.text)
  assert.equal(codeOf(forgedResponse), 'INVALID_CANVAS_INPUT')
  assert.deepEqual(await openCanvas(ctx, fixture.group, guardCanvas.id), guardCanvas)
  assert.equal(await projectAssetCount(env, fixture.group, guardCanvas.id), 0)
  const valid = savedCanvas(
    await saveDocument(ctx, {
      group: fixture.group,
      canvasId: guardCanvas.id,
      expectedVersion: guardCanvas.version,
      document: guardDocument,
      imports: guardImports,
    }),
  )
  assert.equal(valid.version, 2)
}

export async function runCanvasIdempotencyScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const fixture = await createIdempotencyFixture(ctx, workspace)
  const firstSaved = await assertConcurrentWritesAreIdempotent(ctx, env, fixture)
  await assertReplayIdentity(ctx, env, workspace, fixture, firstSaved)
  await assertVersionConflicts(ctx, fixture)
  await assertCopyAndConcurrentEdits(ctx, fixture, firstSaved)
  await assertForgedImportDoesNotLeakBeforeValidSave(ctx, env, fixture)
}
