import { accessFail } from './access-policy.ts'
import type { AccessStore } from './access-store.ts'
import type { AssetStore } from './asset-store.ts'
import {
  defaultIdFactory,
  buildImportPlan,
  buildRegistrationInputs,
  cleanupIdsOf,
  libraryHolderOf,
  type ImportPlan,
  type ImportPlanScope,
  type IdFactory,
} from './imports-plan.ts'
import { buildImportRecordInputs } from './imports-records.ts'
import {
  ImportStoreConflictError,
  type ImportPreflightRecord,
  type ImportsStore,
  type ProjectImportRecord,
} from './imports-store.ts'
import { rollbackImport, type RollbackState } from './imports-rollback.ts'
import { putUploadPart, uploadMediaVersion, type UploadPartFn } from './imports-upload.ts'
import type { ParsedImportArchive, ParsedImportProject } from './imports/index.ts'
import type { PlatformAssetsClient, PlatformCaller } from './platform-assets.client.ts'

export type ImportExecutionDeps = {
  assetStore: Pick<
    AssetStore,
    'findReusableImportVersion' | 'registerImportedAssets' | 'deleteImportedAssets' | 'enqueueReleaseOutbox'
  >
  accessStore: Pick<AccessStore, 'createProject' | 'deleteProject'>
  importsStore: Pick<ImportsStore, 'releasePreflight' | 'commitImports'>
  platform: Pick<PlatformAssetsClient, 'createUpload' | 'completeUpload' | 'acquireHold' | 'releaseHold'>
  uploadPart?: UploadPartFn
}

export type ExecuteImportParams = {
  scope: ImportPlanScope
  userId: string
  preflight: ImportPreflightRecord
  parsed: ParsedImportArchive
  newProjects: readonly ParsedImportProject[]
  caller: PlatformCaller
  idFactory?: IdFactory
  uploadPart?: UploadPartFn
}

export async function uploadNewTargets(
  plan: ImportPlan,
  platform: ImportExecutionDeps['platform'],
  caller: PlatformCaller,
  uploadPart: UploadPartFn,
  state: RollbackState,
): Promise<void> {
  for (const target of plan.targets) {
    if (target.reused) continue
    const uploaded = await uploadMediaVersion(
      platform,
      caller,
      {
        name: target.media.name,
        mimeType: target.media.mimeType,
        bytes: target.media.bytes,
        sha256: target.media.sha256,
        data: target.media.data,
      },
      uploadPart,
    )
    target.platformVersionId = uploaded.platformVersionId
    target.platformUploadId = uploaded.uploadId
    target.platformDeduplicated = uploaded.deduplicated
    const holderId = libraryHolderOf(target.assetId)
    await platform.acquireHold(caller, uploaded.platformVersionId, holderId)
    state.holds.push({ versionId: uploaded.platformVersionId, holderId })
  }
}

export async function acquireReferenceHolds(
  plan: ImportPlan,
  platform: ImportExecutionDeps['platform'],
  caller: PlatformCaller,
  state: RollbackState,
): Promise<void> {
  for (const target of plan.targets) {
    if (target.platformVersionId === undefined) throw new Error('导入素材版本尚未上传')
    for (const reference of target.references) {
      await platform.acquireHold(caller, target.platformVersionId, reference.holderId)
      state.holds.push({ versionId: target.platformVersionId, holderId: reference.holderId })
    }
  }
}

async function createPlannedProjects(
  plan: ImportPlan,
  accessStore: ImportExecutionDeps['accessStore'],
  scope: ImportPlanScope,
  state: RollbackState,
): Promise<void> {
  for (const project of plan.projects) {
    await accessStore.createProject({
      id: project.projectId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      ownerNamespace: scope.ownerNamespace,
      name: project.name,
    })
    state.createdProjectIds.push(project.projectId)
  }
}

async function planFor(
  params: ExecuteImportParams,
  deps: ImportExecutionDeps,
  idFactory: IdFactory,
): Promise<ImportPlan> {
  const { scope, newProjects } = params
  return buildImportPlan(
    {
      newProjects,
      scope,
      findReusable: (sha256, contentType) =>
        deps.assetStore.findReusableImportVersion(
          sha256,
          contentType,
          scope.workspaceId,
          scope.ownerNamespace,
        ),
    },
    idFactory,
  )
}

function initialRollbackState(plan: ImportPlan): RollbackState {
  return {
    assetAttempted: false,
    cleanupIds: cleanupIdsOf(plan),
    createdProjectIds: [],
    holds: [],
  }
}

async function executeImportSteps(
  input: { params: ExecuteImportParams; deps: ImportExecutionDeps; idFactory: IdFactory },
  plan: ImportPlan,
  state: RollbackState,
): Promise<ProjectImportRecord[]> {
  const { params, deps, idFactory } = input
  const { scope, preflight, parsed, newProjects, caller, userId } = params
  const uploadPart = params.uploadPart ?? deps.uploadPart ?? putUploadPart
  await uploadNewTargets(plan, deps.platform, caller, uploadPart, state)
  await acquireReferenceHolds(plan, deps.platform, caller, state)
  await createPlannedProjects(plan, deps.accessStore, scope, state)
  const registration = buildRegistrationInputs(plan, scope)
  state.assetAttempted = true
  await deps.assetStore.registerImportedAssets(registration)
  const records = buildImportRecordInputs({
    plan,
    newProjects,
    parsed,
    preflight,
    userId,
    idFactory,
  })
  return deps.importsStore.commitImports({
    preflightId: preflight.id,
    scope,
    records,
  })
}

async function rollbackAfterFailure(
  input: { params: ExecuteImportParams; deps: ImportExecutionDeps; idFactory: IdFactory },
  state: RollbackState,
  error: unknown,
): Promise<never> {
  const { params, deps, idFactory } = input
  await rollbackImport(
    {
      assetStore: deps.assetStore,
      accessStore: deps.accessStore,
      importsStore: deps.importsStore,
      platform: deps.platform,
      idFactory,
    },
    params.scope,
    params.caller,
    params.preflight.id,
    state,
  )
  if (error instanceof ImportStoreConflictError) {
    accessFail('IMPORT_CONFLICT', '来源项目已存在或并发导入冲突', 409, 'import_conflict')
  }
  throw error
}

export async function executeImport(
  params: ExecuteImportParams,
  deps: ImportExecutionDeps,
): Promise<{ records: ProjectImportRecord[] }> {
  const idFactory = params.idFactory ?? defaultIdFactory
  const input = { params, deps, idFactory }
  const plan = await planFor(params, deps, idFactory)
  const state = initialRollbackState(plan)
  try {
    return { records: await executeImportSteps(input, plan, state) }
  } catch (error) {
    return rollbackAfterFailure(input, state, error)
  }
}
