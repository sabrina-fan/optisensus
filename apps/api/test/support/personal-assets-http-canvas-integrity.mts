import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  findIc011PendingAssetOutboxes,
  findIc011PersonalReferenceByTarget,
  insertIc011AssetOutbox,
  installIc011AssetConflictTrigger,
  readIc011AssetOutboxStatus,
  readIc011PendingAssetOutboxes,
  readIc011PendingAssetOutboxesByHolderPrefix,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, openCanvas } from './canvas-http-client.mts'
import { type IcWorkspace, requestPersonal } from './personal-assets-http-setup.mts'
import {
  canvasNode,
  groupOf,
  saveDocument,
  savedCanvas,
  withAssetStore,
  bindingOf,
  listedEntry,
  codeOf,
  projectAssetCount,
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
import { runLateImport } from './personal-assets-http-canvas-integrity-lease.mts'

export { runReferenceRestoreScenario } from './personal-assets-http-canvas-integrity-references.mts'
export { runCanvasReleaseAtomicityScenario } from './personal-assets-http-canvas-integrity-release.mts'

export async function runCanvasImportReuseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const image = await createImageEntry(ctx, workspace, 67)

  const assetId = await reimportNode(ctx, env, workspace, image.id)
  await retryConflictingImport(ctx, env, workspace, image.id, assetId)
}

async function reimportNode(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  entryId: string,
) {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const firstCanvas = await createCanvas(ctx, group, { name: '同节点重导' })
  const node = canvasNode('image', '可重导节点', 80)

  const importNode = (canvas: typeof firstCanvas) =>
    saveDocument(ctx, {
      ...nodeChange(group, canvas, [node]),
      imports: [{ nodeId: node.id, entryId, requestId: randomUUID() }],
    })
  const initial = savedCanvas(await importNode(firstCanvas))
  assert.equal(initial.id, firstCanvas.id)
  const original = bindingOf(initial.document.nodes[0]!)
  const oldHolder = canvasPersonalHolder(platform, original.versionId, firstCanvas.id, node.id)
  const initialEntry = (await listedEntry(ctx, group, entryId))!
  const initialReference = initialEntry.references[0]!
  const releasedReference = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${entryId}/references/${initialReference.id}/delete`,
    { body: {} },
  )
  assert.equal(releasedReference.status, 200, releasedReference.text)
  assert.equal((await listedEntry(ctx, group, entryId))?.references.length, 0)

  platform.failNext('release')
  const removed = savedCanvas(await saveDocument(ctx, nodeChange(group, initial, [])))
  assert.equal(removed.id, firstCanvas.id)
  assert.equal(removed.version, 3)
  assert.equal(platform.isHeld(original.versionId, oldHolder), true)
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 1)

  const reimported = savedCanvas(await importNode(removed))
  const rebound = bindingOf(reimported.document.nodes[0]!)
  const newHolder = canvasPersonalHolder(platform, rebound.versionId, firstCanvas.id, node.id)
  assert.notEqual(newHolder, oldHolder)
  assert.equal(platform.isHeld(original.versionId, oldHolder), true)
  assert.equal(platform.isHeld(rebound.versionId, newHolder), true)
  const pendingOld = await pendingOutbox(env, workspace, oldHolder)
  assert.equal(pendingOld.length, 1)
  await drainPendingOutboxByHolder(env, workspace, oldHolder)
  assert.equal(platform.isHeld(original.versionId, oldHolder), false)
  assert.equal(platform.isHeld(rebound.versionId, newHolder), true)
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 0)
  const revived = await findIc011PersonalReferenceByTarget(adminUrl, {
    ...adminKey(workspace),
    target: `canvas:${firstCanvas.id}:node:${node.id}`,
  })
  assert.ok(revived)
  assert.equal(Number(revived.generation), 2)
  assert.match(revived.holderId, new RegExp(`^personal-ref:.*:g2:[0-9a-f]{8}$`))

  return original.assetId
}

async function retryConflictingImport(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  entryId: string,
  assetId: string,
) {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const secondCanvas = await createCanvas(ctx, group, { name: '导入冲突补偿' })
  const conflictNode = canvasNode('image', '冲突重试节点', 80)

  const request = {
    ...nodeChange(group, secondCanvas, [conflictNode]),
    imports: [{ nodeId: conflictNode.id, entryId, requestId: randomUUID() }],
  }
  const dropConflictTrigger = await installIc011AssetConflictTrigger(adminUrl, secondCanvas.id, assetId)
  let conflictResponse: ApiResponse
  try {
    platform.failNext('release')
    conflictResponse = await saveDocument(ctx, request)
  } finally {
    await dropConflictTrigger()
  }
  assert.equal(conflictResponse.status, 409, conflictResponse.text)
  assert.equal(codeOf(conflictResponse), 'PERSONAL_ASSET_CONFLICT')
  assert.deepEqual(await openCanvas(ctx, group, secondCanvas.id), secondCanvas)

  assert.equal(await projectAssetCount(env, group, secondCanvas.id), 0)
  const failedHolders = await findIc011PendingAssetOutboxes(adminUrl, {
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
  })
  const failedHolder = failedHolders.find((row) =>
    row.holderId.startsWith(`canvas-personal:${secondCanvas.id}:${conflictNode.id}:`),
  )
  assert.ok(failedHolder)
  assert.equal(platform.isHeld(failedHolder.platformVersionId, failedHolder.holderId), true)

  const retried = savedCanvas(await saveDocument(ctx, request))
  const retriedBinding = bindingOf(retried.document.nodes[0]!)
  const retriedHolder = canvasPersonalHolder(
    platform,
    retriedBinding.versionId,
    secondCanvas.id,
    conflictNode.id,
  )
  assert.notEqual(retriedHolder, failedHolder.holderId)
  assert.equal((await pendingOutbox(env, workspace, failedHolder.holderId)).length, 1)
  await drainPendingOutboxByHolder(env, workspace, failedHolder.holderId)
  assert.equal(platform.isHeld(failedHolder.platformVersionId, failedHolder.holderId), false)
  assert.equal(platform.isHeld(retriedBinding.versionId, retriedHolder), true)
  assert.equal((await pendingOutbox(env, workspace, failedHolder.holderId)).length, 0)

  await checkActiveProject(ctx, env, workspace, secondCanvas.id, {
    versionId: retriedBinding.versionId,
    holderId: retriedHolder,
  })
}

async function checkActiveProject(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  canvasId: string,
  { versionId, holderId }: { versionId: string; holderId: string },
) {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const activeProjectOutboxId = `out_test_active_project_${randomUUID()}`
  await insertIc011AssetOutbox(adminUrl, {
    id: activeProjectOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: versionId,
    holderId,
  })
  const reconciled = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    '/reconcile',
    { body: {} },
  )
  assert.equal(reconciled.status, 200, reconciled.text)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, activeProjectOutboxId), 'pending')
  await drainPendingOutboxByHolder(env, workspace, holderId)
  assert.equal(platform.isHeld(versionId, holderId), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, activeProjectOutboxId), 'done')

  assert.equal(await projectAssetCount(env, group, canvasId), 1)
}

export async function runProvisionalOutboxLeaseScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const image = await createImageEntry(ctx, workspace, 89)
  const canvas = await createCanvas(ctx, group, { name: '导入预占租约' })
  const node = canvasNode('image', '预占租约节点', 80)
  const requestId = randomUUID()
  const holderPrefix = `canvas-personal:${canvas.id}:${node.id}:`
  const gate = platform.pauseNextHold()

  const saving = saveDocument(ctx, {
    ...nodeChange(group, canvas, [node]),
    imports: [{ nodeId: node.id, entryId: image.id, requestId }],
  })
  await gate.started
  const { inFlightPersonal, inFlightProject } = await checkLeases(
    env,
    workspace,
    holderPrefix,
    image.assetVersionId!,
  )
  gate.release()
  const saved = savedCanvas(await saving)
  const binding = bindingOf(saved.document.nodes[0]!)
  const holder = canvasPersonalHolder(platform, binding.versionId, canvas.id, node.id)
  assert.equal(platform.isHeld(binding.versionId, holder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, inFlightPersonal.holderId), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, inFlightProject.id), 'done')
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, inFlightPersonal.id), 'done')
  assert.equal(
    (
      await readIc011PendingAssetOutboxesByHolderPrefix(adminUrl, {
        workspaceId: workspace.workspaceId,
        ownerNamespace: workspace.namespace,
        holderPrefix,
      })
    ).length,
    0,
  )
  await runLateImport(ctx, env, workspace)
  assert.equal(platform.isHeld(binding.versionId, holder), true)
  assert.equal(platform.isHeld(image.assetVersionId!, inFlightPersonal.holderId), true)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)
}

async function checkLeases(
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  holderPrefix: string,
  versionId: string,
) {
  const adminUrl = adminUrlOf(env)
  const inFlight = await readIc011PendingAssetOutboxes(adminUrl, {
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
  })
  assert.equal(inFlight.length, 2, '临时项目副本与个人引用各一条 outbox')
  const inFlightProject = inFlight.find((row) => row.holderId.startsWith(holderPrefix))
  const inFlightPersonal = inFlight.find((row) => row.holderId.startsWith('personal-ref:'))
  assert.ok(inFlightProject)
  assert.ok(inFlightPersonal)
  assert.notEqual(inFlightProject.id, inFlightPersonal.id)
  assert.match(inFlightProject.holderId, /^canvas-personal:.*:[0-9a-f]{8}$/u)
  assert.equal(inFlightProject.platformVersionId !== versionId, true)
  assert.equal(inFlightPersonal.platformVersionId, versionId)
  for (const row of [inFlightProject, inFlightPersonal]) {
    assert.match(row.leaseOwner ?? '', /^canvas-import:/u)
    assert.ok(row.leaseExpiresAt instanceof Date)
    assert.ok(row.leaseExpiresAt.getTime() > Date.now())
  }
  const workerVisible = await withAssetStore(env, async (store) => {
    const claimable = (await store.claimableOutbox(new Date(), 500)).filter((row) =>
      inFlight.some((expected) => expected.id === row.id),
    )
    const pending = (await store.pendingOutbox(workspace.workspaceId, workspace.namespace)).filter((row) =>
      inFlight.some((expected) => expected.id === row.id),
    )
    return { claimable: claimable.map((row) => row.id), pending: pending.map((row) => row.id) }
  })
  assert.deepEqual(workerVisible, { claimable: [], pending: [] })
  return { inFlightPersonal, inFlightProject }
}
