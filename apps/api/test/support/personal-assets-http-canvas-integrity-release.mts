import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  insertIc011AssetOutbox,
  insertIc011PersonalReference,
  installIc011ReceiptFailureTrigger,
  readIc011AssetOutboxStatus,
  readIc011PersonalReferenceState,
  readIc011StoredReceipt,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { canvasPath, createCanvas, openCanvas } from './canvas-http-client.mts'
import { type IcWorkspace, listPersonal, type PersonalAssetEntryView } from './personal-assets-http-setup.mts'
import {
  canvasNode,
  groupOf,
  saveDocument,
  savedCanvas,
  withAssetStore,
  bindingOf,
  listedEntry,
} from './personal-assets-http-canvas-shared.mts'
import {
  adminKey,
  adminUrlOf,
  createImageEntry,
  drainPendingOutboxByHolder,
  nodeChange,
  pendingOutbox,
  canvasPersonalHolder,
} from './personal-assets-http-canvas-integrity-fixtures.mts'

type ReleaseFixture = {
  ctx: FlowContext
  env: ApiHttpTestEnvironment
  workspace: IcWorkspace
  image: PersonalAssetEntryView
}

export async function runCanvasReleaseAtomicityScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const image = await createImageEntry(ctx, workspace, 71)

  const fixture = { ctx, env, workspace, image }
  await checkNodeRemoval(fixture)
  await checkCanvasDeletion(fixture)
  await checkExactRelease(fixture)
}

async function withReceiptFailure(adminUrl: string, userId: string, run: () => Promise<ApiResponse>) {
  const drop = await installIc011ReceiptFailureTrigger(adminUrl, userId)
  try {
    return await run()
  } finally {
    await drop()
  }
}

async function importImage({ ctx, env, workspace, image }: ReleaseFixture, name: string, title: string) {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name })
  const node = canvasNode('image', title, 80)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      ...nodeChange(group, canvas, [node]),
      imports: [{ nodeId: node.id, entryId: image.id, requestId: randomUUID() }],
    }),
  )
  assert.equal(saved.id, canvas.id)
  const binding = bindingOf(saved.document.nodes[0]!)
  const projectHolder = canvasPersonalHolder(env.platform, binding.versionId, canvas.id, node.id)
  return { canvas, saved, binding, projectHolder }
}

async function checkNodeRemoval(fixture: ReleaseFixture) {
  const { ctx, env, workspace, image } = fixture
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)

  const { canvas, saved, binding, projectHolder } = await importImage(fixture, '原子释放回执', '原子释放节点')
  const entry = (await listedEntry(ctx, group, image.id))!
  const personalReference = entry.references[0]!
  const personalHolder = `personal-ref:${personalReference.id}`
  const baselineReceipt = (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt

  const remove = () => saveDocument(ctx, nodeChange(group, saved, []))
  const failedSave = await withReceiptFailure(adminUrl, workspace.account.userId, remove)
  assert.ok(failedSave.status >= 500, failedSave.text)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 1)
  assert.equal(platform.isHeld(binding.versionId, projectHolder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, personalHolder), true)
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  assert.deepEqual(
    (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt,
    baselineReceipt,
  )
  savedCanvas(await remove())
  assert.equal((await listedEntry(ctx, group, image.id))?.references.length, 0)
  assert.equal(platform.isHeld(binding.versionId, projectHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, personalHolder), false)
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  const liveReceipt = (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt
  assert.equal(liveReceipt.revision, baselineReceipt.revision + 1)
  assert.deepEqual(await readIc011StoredReceipt(adminUrl, adminKey(workspace)), {
    digest: liveReceipt.digest,
    revision: liveReceipt.revision,
    entryCount: liveReceipt.entryCount,
  })
}

async function checkCanvasDeletion(fixture: ReleaseFixture) {
  const { ctx, env, workspace, image } = fixture
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)

  const { canvas, saved, binding, projectHolder } = await importImage(fixture, '整画布孤立引用', '整画布节点')
  const orphanId = `prf_${randomUUID()}`
  const orphanHolder = `personal-ref:${orphanId}`
  await insertIc011PersonalReference(adminUrl, {
    id: orphanId,
    ...adminKey(workspace),
    entryId: image.id,
    assetVersionId: image.assetVersionId!,
    target: `canvas:${canvas.id}:node:orphan-${randomUUID()}`,
    holderId: orphanHolder,
  })
  assert.equal(platform.seedHold(image.assetVersionId!, orphanHolder), true)

  const remove = () =>
    ctx.client.request(canvasPath(group, canvas.id), {
      method: 'DELETE',
      cookie: group.account.cookie,
      body: { expectedVersion: saved.version },
    })

  const failedDelete = await withReceiptFailure(adminUrl, workspace.account.userId, remove)
  assert.ok(failedDelete.status >= 500, failedDelete.text)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
  assert.equal(platform.isHeld(binding.versionId, projectHolder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, orphanHolder), true)
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  const deleted = await remove()
  assert.equal(deleted.status, 200, deleted.text)
  assert.equal(platform.isHeld(binding.versionId, projectHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, orphanHolder), false)
  assert.equal(await readIc011PersonalReferenceState(adminUrl, orphanId), 'released')
  assert.equal((await pendingOutbox(env, workspace)).length, 0)
  const finalReceipt = (await listPersonal(ctx, group.account.cookie, workspace.workspaceId)).receipt
  assert.deepEqual(await readIc011StoredReceipt(adminUrl, adminKey(workspace)), {
    digest: finalReceipt.digest,
    revision: finalReceipt.revision,
    entryCount: finalReceipt.entryCount,
  })
}

async function checkExactRelease(fixture: ReleaseFixture) {
  const { ctx, env, workspace, image } = fixture
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)

  const { saved, binding, projectHolder } = await importImage(
    fixture,
    '精确 outbox 与持有隔离',
    '精确释放节点',
  )
  const exactReferences = (await listedEntry(ctx, group, image.id))!.references
  assert.equal(exactReferences.length, 1)
  const exactPersonalHolder = `personal-ref:${exactReferences[0]!.id}`

  const holderActivity = await readHolderActivity(env, workspace, {
    personalHolder: exactPersonalHolder,
    personalVersion: image.assetVersionId!,
    projectHolder,
    projectVersion: binding.versionId,
  })
  assert.deepEqual(holderActivity, {
    personalExact: true,
    personalWorkspace: false,
    personalOwner: false,
    personalCy: false,
    personalJm: false,
    personalVersion: false,
    personalHolder: false,
    projectExact: true,
    projectWorkspace: false,
    projectOwner: false,
    projectVersion: false,
    projectHolder: false,
  })

  const unrelatedHolder = `personal-entry:unrelated-${randomUUID()}`
  const unrelatedOutboxId = `out_test_unrelated_${randomUUID()}`
  assert.equal(platform.seedHold(image.assetVersionId!, unrelatedHolder), true)
  await insertIc011AssetOutbox(adminUrl, {
    id: unrelatedOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: image.assetVersionId!,
    holderId: unrelatedHolder,
  })

  savedCanvas(await saveDocument(ctx, nodeChange(group, saved, [])))
  assert.equal(platform.isHeld(binding.versionId, projectHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, exactPersonalHolder), false)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, unrelatedOutboxId), 'pending')
  assert.equal(platform.isHeld(image.assetVersionId!, unrelatedHolder), true)

  await drainPendingOutboxByHolder(env, workspace, unrelatedHolder)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, unrelatedOutboxId), 'done')
  assert.equal(platform.isHeld(image.assetVersionId!, unrelatedHolder), false)
}

async function readHolderActivity(
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  keys: { personalHolder: string; personalVersion: string; projectHolder: string; projectVersion: string },
) {
  return withAssetStore(env, async (store) => {
    const scope = {
      workspaceId: workspace.workspaceId,
      ownerNamespace: workspace.namespace,
      workbench: 'ic' as const,
    }
    const personal = { ...scope, holderId: keys.personalHolder, platformVersionId: keys.personalVersion }
    const project = { ...scope, holderId: keys.projectHolder, platformVersionId: keys.projectVersion }
    return {
      personalExact: await store.holderIsActive(personal),
      personalWorkspace: await store.holderIsActive({
        ...personal,
        workspaceId: `${workspace.workspaceId}-other`,
      }),
      personalOwner: await store.holderIsActive({
        ...personal,
        ownerNamespace: `${workspace.namespace}-other`,
      }),
      personalCy: await store.holderIsActive({ ...personal, workbench: 'cy' }),
      personalJm: await store.holderIsActive({ ...personal, workbench: 'jm' }),
      personalVersion: await store.holderIsActive({
        ...personal,
        platformVersionId: `av_other_${randomUUID()}`,
      }),
      personalHolder: await store.holderIsActive({
        ...personal,
        holderId: `personal-ref:${randomUUID()}`,
      }),
      projectExact: await store.holderIsActive(project),
      projectWorkspace: await store.holderIsActive({
        ...project,
        workspaceId: `${workspace.workspaceId}-other`,
      }),
      projectOwner: await store.holderIsActive({
        ...project,
        ownerNamespace: `${workspace.namespace}-other`,
      }),
      projectVersion: await store.holderIsActive({
        ...project,
        platformVersionId: `av_other_${randomUUID()}`,
      }),
      projectHolder: await store.holderIsActive({ ...project, holderId: `other-${randomUUID()}` }),
    }
  })
}
