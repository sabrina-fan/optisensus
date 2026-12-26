import type { AssetStore } from './asset-store.ts'
import type {
  CanvasDocument,
  CanvasJson,
  CanvasJsonObject,
  CanvasProject,
  CanvasScope,
  ImportedCanvasProject,
} from './canvas/index.ts'
import type { CanvasStore } from './canvas-store.ts'
import { acquireReferenceHolds, uploadNewTargets } from './imports-executor.ts'
import {
  buildImportPlan,
  buildRegistrationInputs,
  cleanupIdsOf,
  defaultIdFactory,
  type IdFactory,
  type ImportPlan,
  type ImportPlanScope,
  type ProjectPlan,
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

type AssetBinding = {
  assetId: string
  referenceId: string
  versionId: string
  versionLinkId: string
}

const referenceFields = ['assetReference', 'sourceAssetReference'] as const

function textKey(metadata: CanvasJsonObject, key: string): string | undefined {
  const value = metadata[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function bindingFor(
  metadata: CanvasJsonObject,
  byStorageKey: ReadonlyMap<string, AssetBinding>,
): AssetBinding | undefined {
  for (const key of ['sourceStorageKey', 'originalStorageKey', 'storageKey']) {
    const value = textKey(metadata, key)
    if (value === undefined) continue
    return byStorageKey.get(value)
  }
  return undefined
}

function remapReferenceValue(value: CanvasJson, binding: AssetBinding): CanvasJson {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
  return {
    ...value,
    assetId: binding.assetId,
    referenceId: binding.referenceId,
    versionId: binding.versionId,
    versionLinkId: binding.versionLinkId,
  }
}

function remapMetadata(
  metadata: CanvasJsonObject,
  byStorageKey: ReadonlyMap<string, AssetBinding>,
): CanvasJsonObject {
  const binding = bindingFor(metadata, byStorageKey)
  if (binding === undefined) return metadata
  let next: CanvasJsonObject | undefined
  for (const field of referenceFields) {
    const current = metadata[field]
    if (current === undefined) continue
    const remapped = remapReferenceValue(current, binding)
    if (remapped === current) continue
    next ??= { ...metadata }
    next[field] = remapped
  }
  return next ?? metadata
}

function remapDocument(
  document: CanvasDocument,
  byStorageKey: ReadonlyMap<string, AssetBinding>,
): CanvasDocument {
  const nodes = document.nodes.map((node) => {
    const metadata = remapMetadata(node.metadata, byStorageKey)
    return metadata === node.metadata ? node : { ...node, metadata }
  })
  const unchanged = nodes.every((node, index) => node === document.nodes[index])
  return unchanged ? document : { ...document, nodes }
}

function boundReferences(
  plan: ImportPlan,
  planned: ProjectPlan,
  document: CanvasDocument,
): Map<string, AssetBinding> {
  const targetByKey = new Map(plan.targets.map((target) => [target.key, target]))
  const byPath = new Map<string, AssetBinding>()
  for (const link of planned.mediaLinks) {
    const target = targetByKey.get(link.targetKey)
    if (target === undefined) throw new Error('导入媒体引用规划失败')
    if (target.platformVersionId === undefined || target.platformVersionId.length === 0) {
      throw new Error('导入素材版本尚未上传')
    }
    byPath.set(link.archiveMember, {
      assetId: target.assetId,
      referenceId: link.referenceId,
      versionId: target.platformVersionId,
      versionLinkId: target.linkId,
    })
  }
  const byStorageKey = new Map<string, AssetBinding>()
  for (const media of document.media) {
    const binding = byPath.get(media.path)
    if (binding !== undefined) byStorageKey.set(media.storageKey, binding)
  }
  return byStorageKey
}

function projectForPlan(plan: ImportPlan, planned: ProjectPlan, projects: readonly ImportedCanvasProject[]) {
  const project = projects[planned.projectIndex]
  if (project === undefined) throw new Error('画布归档项目缺失')
  const document = remapDocument(project.document, boundReferences(plan, planned, project.document))
  return {
    id: planned.projectId,
    project: document === project.document ? project : { ...project, document },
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
    const projects = plan.projects.map((planned) => projectForPlan(plan, planned, params.projects))
    return await deps.canvasStore.importArchive({ scope: canvasScopeOf(params), projects })
  } catch (error) {
    await rollbackCanvasArchive(params, deps, state, idFactory)
    throw error
  }
}
