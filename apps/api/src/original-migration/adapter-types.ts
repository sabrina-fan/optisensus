import type { AccessStore } from '../access-store.ts'
import type { AssetStore } from '../asset-store.ts'
import type { BookStore } from '../book-store.ts'
import type { CanvasStore } from '../canvas-store.ts'
import type { ImportsStore } from '../imports-store.ts'
import type { JmStore } from '../jm-store.ts'
import type { PersonalAssetStore } from '../personal-assets/store.ts'
import type { PopostStore } from '../popost/store.ts'
import type { PromptStore } from '../prompt-store.ts'
import type { ScriptVideoStore } from '../script-video/store.ts'
import type { WorkflowStore } from '../workflow-store.ts'
import type { CatalogFile, CatalogUnit } from './catalog-types.ts'
import type { ArtifactStore } from './artifact-store.ts'
import type { LocalObjectStorePlatform } from './local-object-store.ts'
import type {
  MigrationDisposition,
  MigrationMappingReport,
  MigrationMetrics,
  MigrationPaths,
  MigrationProjectMapping,
  MigrationScope,
  MigrationSourceKind,
  MigrationTarget,
} from './types.ts'

export type MigrationAccessStore = Pick<
  AccessStore,
  'projectFor' | 'projectRouteScope' | 'createProject' | 'deleteProject'
>

export type MigrationImportsStore = Pick<
  ImportsStore,
  | 'createPreflight'
  | 'preflightById'
  | 'claimPreflight'
  | 'releasePreflight'
  | 'importBySource'
  | 'importById'
  | 'commitImports'
>

export type PersonalAssetCompareAndRemove = (input: {
  readonly scope: {
    readonly userId: string
    readonly workspaceId: string
    readonly ownerNamespace: string
    readonly workbench: 'ic'
  }
  readonly entryId: string
  readonly expectedFingerprint: string
  readonly now: Date
  readonly receiptId: string
}) => Promise<{ readonly removed: boolean }>

export type MigrationPersonalAssetStore = Pick<PersonalAssetStore, 'entry' | 'createEntries' | 'sync'> & {
  readonly removeIfUnchanged?: PersonalAssetCompareAndRemove
}

export type CyStudioProjectTarget = {
  readonly unit: CatalogUnit
  readonly sourceProjectId: string
  readonly sourceVersion: string
}

export type CyStudioProjectIdFor = (input: CyStudioProjectTarget) => string | null | Promise<string | null>

export type CyStudioAdapterDeps = {
  readonly imports: MigrationImportsStore
  readonly access: Pick<AccessStore, 'projectFor'>
  readonly projectIdFor: CyStudioProjectIdFor
}

export type MigrationDeps = {
  readonly platform: LocalObjectStorePlatform
  readonly canvas?: Pick<CanvasStore, 'list' | 'open' | 'importArchive' | 'softDelete'>
  readonly asset?: Pick<
    AssetStore,
    'findReusableImportVersion' | 'registerImportedAssets' | 'deleteImportedAssets' | 'enqueueReleaseOutbox'
  >
  readonly access?: MigrationAccessStore
  readonly imports?: MigrationImportsStore
  readonly personalAssets?: MigrationPersonalAssetStore
  readonly books?: Pick<
    BookStore,
    'create' | 'detail' | 'findPageImage' | 'savePageImage' | 'studio' | 'saveStudio'
  >
  readonly jm?: Pick<
    JmStore,
    | 'createTask'
    | 'taskById'
    | 'createLibrary'
    | 'libraryById'
    | 'assetFor'
    | 'createUpload'
    | 'uploadById'
    | 'completeLibraryAsset'
    | 'createDraft'
    | 'draftByCheckpoint'
    | 'applyLibraryToTask'
    | 'taskMediaFor'
    | 'pendingOutbox'
    | 'claimOutboxLease'
    | 'markOutboxDone'
    | 'releaseOutboxLease'
    | 'settingsFor'
    | 'taskByIdInWorkspace'
  >
  readonly workflows?: Pick<WorkflowStore, 'createWorkflow' | 'findWorkflow'>
  readonly prompts?: Pick<
    PromptStore,
    'createCategory' | 'createPrompt' | 'listCategories' | 'listPrompts' | 'getPrompt' | 'deletePrompt'
  >
  readonly scriptVideo?: Pick<ScriptVideoStore, 'createCopyWithVersion' | 'findCopy' | 'findVersion'>
  readonly popost?: Pick<PopostStore, 'createProjectWithVersion'>
  readonly now?: () => Date
}

export type AdapterContext = {
  readonly unit: CatalogUnit
  readonly sourceFiles: readonly CatalogFile[]
  readonly batchId: string
  readonly scope: MigrationScope
  readonly paths: MigrationPaths
  readonly projectMappings: readonly MigrationProjectMapping[]
  readonly deps: MigrationDeps
  readonly artifacts: ArtifactStore
  readonly now: Date
}

export type AdapterFileOutcome = {
  readonly sourceKey: string
  readonly disposition: MigrationDisposition
  readonly reasonCodes: readonly string[]
  readonly targetKind?: string
  readonly targetId?: string
}

export type AdapterMapping = {
  readonly sourceKey: string
  readonly targetKind: string
  readonly targetId: string
  readonly status: MigrationTarget['status']
  readonly reasonCodes: readonly string[]
}

export type AdapterResult = {
  readonly status: MigrationDisposition
  readonly metrics: MigrationMetrics
  readonly targets: readonly MigrationTarget[]
  readonly mappings: readonly AdapterMapping[]
  readonly fileOutcomes: readonly AdapterFileOutcome[]
  readonly missingReferenceDigests: readonly string[]
  readonly unmappedFields: readonly string[]
  readonly reasonCodes: readonly string[]
  readonly originalPreserved: boolean
}

export type Adapter = (context: AdapterContext) => Promise<AdapterResult>

export function personalAssetHolderId(entryId: string): string {
  return `personal-entry:${entryId}`
}

type PrimarySource = {
  readonly sourceKey: string
  readonly sourceKind: MigrationSourceKind
  readonly sourceDigest: string
}

type MappingInput = PrimarySource & {
  readonly mapping: AdapterMapping
}

export function mappingReport(input: MappingInput): MigrationMappingReport {
  return {
    sourceKey: input.mapping.sourceKey,
    sourceKind: input.sourceKind,
    sourceDigest: input.sourceDigest,
    targetKind: input.mapping.targetKind,
    targetId: input.mapping.targetId,
    status: input.mapping.status,
    reasonCodes: input.mapping.reasonCodes,
  }
}

export function fileOf(unit: CatalogUnit): CatalogFile {
  const manifest = unit.manifest
  if (manifest !== null) return manifest
  const first = unit.files[0]
  if (first === undefined) throw new Error('MIGRATION_UNIT_EMPTY')
  return first
}
