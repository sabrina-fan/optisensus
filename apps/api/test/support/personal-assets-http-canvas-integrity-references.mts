import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  insertIc011AssetOutbox,
  insertIc011PersonalReference,
  installIc011OutboxUpdateFailureTrigger,
  readIc011AssetOutboxStatus,
  readIc011PersonalReferenceById,
} from '../../../../infrastructure/database/support/ic011-resource-release-probe.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas, openCanvas } from './canvas-http-client.mts'
import {
  type IcWorkspace,
  requestPersonal,
  type PersonalAssetEntryView,
} from './personal-assets-http-setup.mts'
import {
  canvasNode,
  groupOf,
  saveDocument,
  savedCanvas,
  withAssetStore,
  codeOf,
} from './personal-assets-http-canvas-shared.mts'
import {
  adminKey,
  adminUrlOf,
  createImageEntry,
  drainPendingOutboxByHolder,
  nodeChange,
  pendingOutbox,
} from './personal-assets-http-canvas-integrity-fixtures.mts'

type ReferenceMutation = { reference?: { id: string; state: string } }
type OutboxSummary = { outbox?: { drained: number; pending: number } }

async function addPersonalReference(
  ctx: FlowContext,
  workspace: IcWorkspace,
  entryId: string,
  target: string,
): Promise<NonNullable<ReferenceMutation['reference']>> {
  const response = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${entryId}/references`,
    { body: { target } },
  )
  assert.equal(response.status, 201, response.text)
  const reference = (response.body as ReferenceMutation).reference
  assert.ok(reference)
  return reference
}

async function createTarget(ctx: FlowContext, workspace: IcWorkspace, name: string, title: string) {
  const group = groupOf(workspace)
  const canvas = await createCanvas(ctx, group, { name })
  const node = { ...canvasNode('text', title, 80), metadata: { content: '引用目标文本' } }
  const saved = savedCanvas(await saveDocument(ctx, nodeChange(group, canvas, [node])))
  return { canvasId: canvas.id, saved, target: `canvas:${canvas.id}:node:${node.id}` }
}

export async function runReferenceRestoreScenario(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
): Promise<void> {
  const group = groupOf(workspace)
  const platform = env.platform

  const { canvasId, saved, target } = await createTarget(ctx, workspace, '引用恢复与代际', '引用目标')
  const image = await createImageEntry(ctx, workspace, 61)
  const first = await addPersonalReference(ctx, workspace, image.id, target)
  const oldHolder = `personal-ref:${first.id}`
  assert.equal(platform.isHeld(image.assetVersionId!, oldHolder), true)

  platform.failNext('release')
  const removed = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references/${first.id}/delete`,
    { body: {} },
  )
  assert.equal(removed.status, 200, removed.text)
  assert.equal((removed.body as OutboxSummary).outbox?.pending, 1)
  assert.equal(platform.isHeld(image.assetVersionId!, oldHolder), true)
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 1)

  await raceRestores(ctx, env, workspace, image.id, target)
  const adminUrl = adminUrlOf(env)
  const reference = await readIc011PersonalReferenceById(adminUrl, first.id)
  assert.ok(reference)
  assert.equal(reference.state, 'active')
  assert.equal(Number(reference.generation), 2)
  assert.match(reference.holderId, new RegExp(`^personal-ref:${first.id}:g2:[0-9a-f]{8}$`))
  const newHolder = reference.holderId
  assert.notEqual(newHolder, oldHolder)
  assert.equal(platform.isHeld(image.assetVersionId!, oldHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.deepEqual(
    platform.activeHolds(image.assetVersionId!).sort(),
    [`personal-entry:${image.id}`, newHolder].sort(),
  )
  assert.equal((await pendingOutbox(env, workspace, oldHolder)).length, 0)

  await checkActiveHolder(ctx, env, workspace, image, newHolder)
  assert.deepEqual(await openCanvas(ctx, group, canvasId), saved)
  await restoreWithFailedOutboxUpdate(ctx, env, workspace, image, {
    target,
    referenceId: first.id,
    newHolder,
  })
  await restoreLegacyReference(ctx, env, workspace)
}

async function raceRestores(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  entryId: string,
  target: string,
) {
  const restore = () =>
    requestPersonal(ctx, workspace.account.cookie, workspace.workspaceId, `/entries/${entryId}/references`, {
      body: { target },
    })
  const gate = env.platform.pauseNextHold()
  const restoreA = restore()
  const restoreB = restore()
  await gate.started
  gate.release()
  const [outcomeA, outcomeB] = await Promise.all([restoreA, restoreB])
  const statuses = [outcomeA.status, outcomeB.status].sort((left, right) => left - right)
  assert.deepEqual(statuses, [201, 409])
  assert.equal(outcomeA.status === 409 ? codeOf(outcomeA) : codeOf(outcomeB), 'PERSONAL_ASSET_CONFLICT')
}

async function checkActiveHolder(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  image: PersonalAssetEntryView,
  newHolder: string,
) {
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const enqueue = async () => {
    const activeOutboxId = `out_test_active_${randomUUID()}`
    await insertIc011AssetOutbox(adminUrl, {
      id: activeOutboxId,
      workspaceId: workspace.workspaceId,
      ownerNamespace: workspace.namespace,
      platformVersionId: image.assetVersionId!,
      holderId: newHolder,
    })

    return activeOutboxId
  }
  const activeOutboxId = await enqueue()
  await drainActiveReference(env, workspace, activeOutboxId)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, activeOutboxId), 'done')
  await enqueue()
  const reconciled = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    '/reconcile',
    { body: {} },
  )
  assert.equal(reconciled.status, 200, reconciled.text)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
}

async function drainActiveReference(
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  activeOutboxId: string,
) {
  const { drainAssetOutboxRow } = (await import(
    new URL('../../dist/asset-outbox-drain.js', import.meta.url).href
  )) as typeof import('../../src/asset-outbox-drain.ts')
  let releaseCalls = 0
  await withAssetStore(env, async (assetStore) => {
    const row = (await assetStore.pendingOutbox(workspace.workspaceId, workspace.namespace)).find(
      (candidate) => candidate.id === activeOutboxId,
    )
    assert.ok(row)
    const result = await drainAssetOutboxRow(
      {
        assetStore,
        platform: {
          acquireHold: async () => {
            throw new Error('active holder must not reacquire')
          },
          releaseHold: async () => {
            releaseCalls += 1
          },
        },
        caller: { ownerNamespace: workspace.namespace, actorId: workspace.account.userId },
        workspaceId: workspace.workspaceId,
        ownerNamespace: workspace.namespace,
        workbench: 'ic',
      },
      row,
    )
    assert.equal(result, 'done')
  })
  assert.equal(releaseCalls, 0)
}

async function restoreWithFailedOutboxUpdate(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  workspace: IcWorkspace,
  image: PersonalAssetEntryView,
  { target, referenceId, newHolder }: { target: string; referenceId: string; newHolder: string },
) {
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  platform.failNext('release')
  const removedAgain = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${image.id}/references/${referenceId}/delete`,
    { body: {} },
  )
  assert.equal(removedAgain.status, 200, removedAgain.text)
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), true)
  assert.equal((await pendingOutbox(env, workspace, newHolder)).length, 1)

  const dropOutboxFailure = await installIc011OutboxUpdateFailureTrigger(adminUrl, newHolder)
  let restoredWhileOutboxUpdateFails: ApiResponse
  try {
    restoredWhileOutboxUpdateFails = await requestPersonal(
      ctx,
      workspace.account.cookie,
      workspace.workspaceId,
      `/entries/${image.id}/references`,
      { body: { target } },
    )
  } finally {
    await dropOutboxFailure()
  }
  assert.equal(restoredWhileOutboxUpdateFails.status, 201, restoredWhileOutboxUpdateFails.text)
  const third = await readIc011PersonalReferenceById(adminUrl, referenceId)
  assert.ok(third)
  assert.equal(third.state, 'active')
  assert.equal(Number(third.generation), 3)
  assert.match(third.holderId, new RegExp(`^personal-ref:${referenceId}:g3:[0-9a-f]{8}$`))
  assert.equal(platform.isHeld(image.assetVersionId!, newHolder), false)
  assert.equal(platform.isHeld(image.assetVersionId!, third.holderId), true)
  assert.equal((await pendingOutbox(env, workspace, newHolder)).length, 1)

  await drainPendingOutboxByHolder(env, workspace, newHolder)
  assert.equal((await pendingOutbox(env, workspace, newHolder)).length, 0)
  assert.equal(platform.isHeld(image.assetVersionId!, third.holderId), true)
}

async function restoreLegacyReference(ctx: FlowContext, env: ApiHttpTestEnvironment, workspace: IcWorkspace) {
  const platform = env.platform
  const adminUrl = adminUrlOf(env)
  const { target: legacyTarget } = await createTarget(ctx, workspace, '旧引用空版本恢复', '旧引用目标')
  const legacyImage = await createImageEntry(ctx, workspace, 67)
  const legacyReferenceId = `prf_${randomUUID()}`
  const legacyHolder = `personal-ref:${legacyReferenceId}`
  const legacyOutboxId = `out_test_legacy_${randomUUID()}`
  await insertIc011PersonalReference(adminUrl, {
    id: legacyReferenceId,
    ...adminKey(workspace),
    entryId: legacyImage.id,
    assetVersionId: null,
    target: legacyTarget,
    holderId: legacyHolder,
    state: 'released',
    generation: 1,
  })
  assert.equal(platform.seedHold(legacyImage.assetVersionId!, legacyHolder), true)
  await insertIc011AssetOutbox(adminUrl, {
    id: legacyOutboxId,
    workspaceId: workspace.workspaceId,
    ownerNamespace: workspace.namespace,
    platformVersionId: legacyImage.assetVersionId!,
    holderId: legacyHolder,
  })

  const restoredLegacy = await requestPersonal(
    ctx,
    workspace.account.cookie,
    workspace.workspaceId,
    `/entries/${legacyImage.id}/references`,
    { body: { target: legacyTarget } },
  )
  assert.equal(restoredLegacy.status, 201, restoredLegacy.text)
  const legacyReference = await readIc011PersonalReferenceById(adminUrl, legacyReferenceId)
  assert.ok(legacyReference)
  assert.equal(legacyReference.state, 'active')
  assert.equal(Number(legacyReference.generation), 2)
  assert.match(legacyReference.holderId, new RegExp(`^personal-ref:${legacyReferenceId}:g2:[0-9a-f]{8}$`))
  assert.equal(platform.isHeld(legacyImage.assetVersionId!, legacyHolder), false)
  assert.equal(platform.isHeld(legacyImage.assetVersionId!, legacyReference.holderId), true)
  assert.equal(await readIc011AssetOutboxStatus(adminUrl, legacyOutboxId), 'done')
  assert.equal((await pendingOutbox(env, workspace, legacyHolder)).length, 0)
}
