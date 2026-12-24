import type { AccessStore } from './access-store.ts'
import type { AssetStore } from './asset-store.ts'
import type { ImportsStore } from './imports-store.ts'
import type { IdFactory } from './imports-plan.ts'
import type { ImportWorkbench } from './imports/index.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

export type RollbackState = {
  assetAttempted: boolean
  cleanupIds: {
    referenceIds: string[]
    linkIds: string[]
    assetIds: string[]
  }
  createdProjectIds: string[]
  holds: { versionId: string; holderId: string }[]
}

export type RollbackScope = {
  workspaceId: string
  ownerNamespace: string
  workbench: ImportWorkbench
}

export type RollbackDeps = {
  assetStore: Pick<AssetStore, 'deleteImportedAssets' | 'enqueueReleaseOutbox'>
  accessStore: Pick<AccessStore, 'deleteProject'>
  importsStore: Pick<ImportsStore, 'releasePreflight'>
  platform: Pick<PlatformAssetsClient, 'releaseHold'>
  idFactory: IdFactory
}

async function releaseHoldWithOutbox(
  deps: RollbackDeps,
  scope: RollbackScope,
  caller: PlatformCaller,
  hold: { versionId: string; holderId: string },
): Promise<void> {
  try {
    await deps.platform.releaseHold(caller, hold.versionId, hold.holderId)
    return
  } catch {
    // 平台释放失败时登记补偿 outbox，交由既有对账流程处理。
  }
  try {
    await deps.assetStore.enqueueReleaseOutbox({
      id: deps.idFactory('obx'),
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      platformVersionId: hold.versionId,
      holderId: hold.holderId,
    })
  } catch {
    // 清理阶段不覆盖原始失败。
  }
}

async function rollbackRegisteredAssets(
  deps: RollbackDeps,
  scope: RollbackScope,
  state: RollbackState,
): Promise<void> {
  if (!state.assetAttempted) return
  try {
    await deps.assetStore.deleteImportedAssets({
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      referenceIds: state.cleanupIds.referenceIds,
      linkIds: state.cleanupIds.linkIds,
      assetIds: state.cleanupIds.assetIds,
    })
  } catch {
    // 清理阶段独立执行，不阻断后续项目与持有释放。
  }
}

async function rollbackProjects(
  deps: RollbackDeps,
  scope: RollbackScope,
  state: RollbackState,
): Promise<void> {
  for (const projectId of [...state.createdProjectIds].reverse()) {
    try {
      await deps.accessStore.deleteProject(
        scope.workspaceId,
        scope.workbench,
        scope.ownerNamespace,
        projectId,
      )
    } catch {
      // 清理阶段独立执行。
    }
  }
}

async function rollbackHolds(
  deps: RollbackDeps,
  scope: RollbackScope,
  caller: PlatformCaller,
  state: RollbackState,
): Promise<void> {
  for (const hold of [...state.holds].reverse()) {
    await releaseHoldWithOutbox(deps, scope, caller, hold)
  }
}

export async function rollbackImport(
  deps: RollbackDeps,
  scope: RollbackScope,
  caller: PlatformCaller,
  preflightId: string,
  state: RollbackState,
): Promise<void> {
  await rollbackRegisteredAssets(deps, scope, state)
  await rollbackProjects(deps, scope, state)
  await rollbackHolds(deps, scope, caller, state)
  try {
    await deps.importsStore.releasePreflight(preflightId, {
      workspaceId: scope.workspaceId,
      ownerNamespace: scope.ownerNamespace,
      workbench: scope.workbench,
    })
  } catch {
    // 清理阶段不覆盖原始失败。
  }
}
