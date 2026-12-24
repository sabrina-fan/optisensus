import type { AssetStore } from './asset-store.ts'
import type { CanvasProject, CanvasScope, ImportedCanvasProject } from './canvas/index.ts'
import type { CanvasStore } from './canvas-store.ts'
import { acquireReferenceHolds, uploadNewTargets } from './imports-executor.ts'
import {
  buildImportPlan,
  buildRegistrationInputs,
  cleanupIdsOf,
  defaultIdFactory,
  type IdFactory,
  type ImportPlanScope,
} from './imports-plan.ts'
import type { RollbackState } from './imports-rollback.ts'
import { putUploadPart, type UploadPartFn } from './imports-upload.ts'
import type { ParsedImportArchive } from './imports/index.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

export type CanvasArchiveImportDeps = {
  canvasStore: Pick<CanvasStore, 'importArchive'>
  assetStore: Pick<
    AssetStore,
    'findReusableImportVersion' | 'registerImportedAssets' | 'deleteImportedAssets' | 'enqueueReleaseOutbox'
  >
  platform: Pick<PlatformAssetsClient, 'createUpload' | 'completeUpload' | 'acquireHold' | 'releaseHold'>
  uploadPart?: UploadPartFn
}

export type ImportCanvasArchiveParams = {
  scope: { workspaceId: string; ownerNamespace: string }
  parsed: ParsedImportArchive
  projects: readonly ImportedCanvasProject[]
  caller: PlatformCaller
  idFactory?: IdFactory
  uploadPart?: UploadPartFn
}

function planScopeOf(params: ImportCanvasArchiveParams): ImportPlanScope {
  return {
    workspaceId: params.scope.workspaceId,
    ownerNamespace: params.scope.ownerNamespace,
    workbench: 'ic',
  }
}

function canvasScopeOf(params: ImportCanvasArchiveParams): CanvasScope {
  return {
    workspaceId: params.scope.workspaceId,
    ownerNamespace: params.scope.ownerNamespace,
    workbench: 'ic',
  }
}

async function rollbackCanvasArchive(
  params: ImportCanvasArchiveParams,
  deps: CanvasArchiveImportDeps,
  state: RollbackState,
  idFactory: IdFactory,
): Promise<void> {
  if (state.assetAttempted) {
    try {
      await deps.assetStore.deleteImportedAssets({
        workspaceId: params.scope.workspaceId,
        ownerNamespace: params.scope.ownerNamespace,
        ...state.cleanupIds,
      })
    } catch {
      // 清理阶段独立执行，不覆盖原始失败。
    }
  }
  for (const hold of [...state.holds].reverse()) {
    try {
      await deps.platform.releaseHold(params.caller, hold.versionId, hold.holderId)
      continue
    } catch {
      // 平台释放失败时登记补偿 outbox，交由既有对账流程处理。
    }
    try {
      await deps.assetStore.enqueueReleaseOutbox({
        id: idFactory('obx'),
        workspaceId: params.scope.workspaceId,
        ownerNamespace: params.scope.ownerNamespace,
        platformVersionId: hold.versionId,
        holderId: hold.holderId,
      })
    } catch {
      // 清理阶段不覆盖原始失败。
    }
  }
}

export async function importCanvasArchive(
  params: ImportCanvasArchiveParams,
  deps: CanvasArchiveImportDeps,
): Promise<CanvasProject[]> {
  const idFactory = params.idFactory ?? defaultIdFactory
  if (params.parsed.projects.length !== params.projects.length) {
    throw new Error('画布归档解析结果与文档不一致')
  }
  const planScope = planScopeOf(params)
  const plan = await buildImportPlan(
    {
      newProjects: params.parsed.projects,
      scope: planScope,
      findReusable: (sha256, contentType) =>
        deps.assetStore.findReusableImportVersion(
          sha256,
          contentType,
          planScope.workspaceId,
          planScope.ownerNamespace,
        ),
    },
    idFactory,
  )
  const state: RollbackState = {
    assetAttempted: false,
    cleanupIds: cleanupIdsOf(plan),
    createdProjectIds: [],
    holds: [],
  }
  const uploadPart = params.uploadPart ?? deps.uploadPart ?? putUploadPart
  try {
    await uploadNewTargets(plan, deps.platform, params.caller, uploadPart, state)
    await acquireReferenceHolds(plan, deps.platform, params.caller, state)
    const registration = buildRegistrationInputs(plan, planScope)
    state.assetAttempted = true
    await deps.assetStore.registerImportedAssets(registration)
    const projects = plan.projects.map((planned) => {
      const project = params.projects[planned.projectIndex]
      if (project === undefined) throw new Error('画布归档项目缺失')
      return { id: planned.projectId, project }
    })
    return await deps.canvasStore.importArchive({ scope: canvasScopeOf(params), projects })
  } catch (error) {
    await rollbackCanvasArchive(params, deps, state, idFactory)
    throw error
  }
}
