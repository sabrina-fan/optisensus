import { databaseAdminUrl } from '@optisensus/database'
import { installIc011ReceiptFailureTrigger } from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { CanvasNode } from '../../src/canvas/index.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, openCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import {
  canvasNode,
  codeOf,
  createEntry,
  groupOf,
  hasCanvasPersonalHold,
  listedEntry,
  projectAssetCount,
  saveDocument,
  savedCanvas,
  withAssetStore,
  type Group,
  type ImportDeclaration,
} from './personal-assets-http-canvas-shared.mts'
import { syntheticPng, type IcWorkspace } from './personal-assets-http-setup.mts'

type RollbackFixture = {
  group: Group
  canvas: CanvasProjectView
  imageEntryId: string
  imageVersionId: string
}

type RetryAttempt = {
  node: CanvasNode
  imports: ImportDeclaration[]
}

async function createRollbackFixture(ctx: FlowContext, workspace: IcWorkspace): Promise<RollbackFixture> {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name: '插入失败补偿' })
  const image = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '回滚图片',
    fileName: 'rollback.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(85, 250).toString('base64'),
  })
  return { group, canvas, imageEntryId: image.id, imageVersionId: image.assetVersionId! }
}

async function assertEveryFaultRollsBack(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: RollbackFixture,
): Promise<RetryAttempt> {
  let lastAttempt: RetryAttempt | undefined
  for (const fault of ['read', 'upload', 'complete', 'hold'] as const) {
    env.platform.failNext(fault)
    const node = canvasNode('image', '回滚节点 ' + fault, 80)
    const imports = [{ nodeId: node.id, entryId: fixture.imageEntryId, requestId: randomUUID() }]
    const response = await saveDocument(ctx, {
      group: fixture.group,
      canvasId: fixture.canvas.id,
      expectedVersion: fixture.canvas.version,
      document: { ...fixture.canvas.document, nodes: [node] },
      imports,
    })
    assert.notEqual(response.status, 200, `${fault}: ${response.text}`)
    assert.equal(codeOf(response), 'PERSONAL_ASSET_STORAGE_FAILED', `${fault}: ${response.text}`)
    assert.deepEqual(await openCanvas(ctx, fixture.group, fixture.canvas.id), fixture.canvas)
    assert.deepEqual((await listedEntry(ctx, fixture.group, fixture.imageEntryId))?.references, [])
    assert.equal(
      hasCanvasPersonalHold(env.platform, fixture.imageVersionId, fixture.canvas.id, node.id),
      false,
    )
    assert.deepEqual(env.platform.activeHolds(fixture.imageVersionId), [
      `personal-entry:${fixture.imageEntryId}`,
    ])
    await withAssetStore(env, async (store) => {
      const assets = await store.assetsForProject(
        fixture.canvas.id,
        fixture.group.workspaceId,
        fixture.group.namespace,
      )
      const pending = await store.pendingOutbox(fixture.group.workspaceId, fixture.group.namespace)
      assert.equal(pending.length, 0)
      assert.equal(assets.length, 0)
    })
    lastAttempt = { node, imports }
  }
  assert.ok(lastAttempt)
  return lastAttempt
}

async function assertReceiptFailureRollsBack(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  { group, canvas, imageEntryId, imageVersionId }: RollbackFixture,
  attempt: RetryAttempt,
): Promise<void> {
  const { platform } = env
  const adminUrl = databaseAdminUrl(env.container.adminUrl, env.space.database)
  const holdEventStart = platform.holdEvents.length
  const dropReceiptTrigger = await installIc011ReceiptFailureTrigger(adminUrl, group.account.userId)
  let receiptFailed
  try {
    receiptFailed = await saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [attempt.node] },
      imports: attempt.imports,
    })
  } finally {
    await dropReceiptTrigger()
  }
  assert.ok(receiptFailed.status >= 500, receiptFailed.text)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)
  assert.deepEqual((await listedEntry(ctx, group, imageEntryId))?.references, [])
  assert.deepEqual(platform.activeHolds(imageVersionId), [`personal-entry:${imageEntryId}`])
  const acquiredDuringFailure = platform.holdEvents
    .slice(holdEventStart)
    .filter(
      (event) =>
        event.action === 'acquire' && event.ownerNamespace === group.namespace && event.outcome === 'active',
    )
  assert.ok(acquiredDuringFailure.length >= 2)
  for (const event of acquiredDuringFailure) {
    assert.equal(platform.isHeld(event.versionId, event.holderId), false)
  }
  assert.equal(
    await withAssetStore(env, async (store) => {
      const assets = await store.assetsForProject(canvas.id, group.workspaceId, group.namespace)
      const pending = await store.pendingOutbox(group.workspaceId, group.namespace)
      assert.equal(pending.length, 0)
      return assets.length
    }),
    0,
  )
}

async function assertRetryAndReplay(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  fixture: RollbackFixture,
  attempt: RetryAttempt,
): Promise<void> {
  const request = {
    group: fixture.group,
    canvasId: fixture.canvas.id,
    expectedVersion: fixture.canvas.version,
    document: { ...fixture.canvas.document, nodes: [attempt.node] },
    imports: attempt.imports,
  }
  const retried = savedCanvas(await saveDocument(ctx, request))
  assert.equal(retried.version, 2)
  assert.equal(retried.document.nodes.length, 1)
  assert.equal(retried.document.media.length, 1)
  assert.equal((await listedEntry(ctx, fixture.group, fixture.imageEntryId))?.references.length, 1)
  assert.equal(await projectAssetCount(env, fixture.group, fixture.canvas.id), 1)
  const replayed = savedCanvas(await saveDocument(ctx, request))
  assert.deepEqual(replayed, retried)
  assert.equal((await listedEntry(ctx, fixture.group, fixture.imageEntryId))?.references.length, 1)
}

export async function runCanvasRollbackScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const fixture = await createRollbackFixture(ctx, workspace)
  const attempt = await assertEveryFaultRollsBack(ctx, env, fixture)
  await assertReceiptFailureRollsBack(ctx, env, fixture, attempt)
  await assertRetryAndReplay(ctx, env, fixture, attempt)
}
