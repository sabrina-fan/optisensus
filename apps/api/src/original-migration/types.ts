export const ORIGINAL_MIGRATION_SCHEMA = 1 as const

export type MigrationCommand = 'plan' | 'apply' | 'verify' | 'rollback' | 'report'

export type MigrationWorkbench = 'ic' | 'cy' | 'jm' | 'script-video' | 'popost' | 'remake' | 'unknown'

export type MigrationSourceKind =
  | 'ic-zip'
  | 'ic-sqlite'
  | 'ic-personal-zip'
  | 'cy-book-dir'
  | 'cy-studio-project'
  | 'cy-job'
  | 'jm-task'
  | 'jm-library'
  | 'jm-output'
  | 'jm-auxiliary'
  | 'script-video'
  | 'popost-zip'
  | 'popost-media'
  | 'remake-zip'
  | 'remake-media'
  | 'raw-file'

export type MigrationProjectWorkbench = 'ic' | 'cy' | 'jm'

export type MigrationProjectMapping = {
  readonly workbench: MigrationProjectWorkbench
  readonly sourceKind: MigrationSourceKind
  readonly sourceProjectId: string
  readonly sourceDigest?: string
  readonly projectId: string
}

export type MigrationDisposition =
  | 'mapped'
  | 'raw_preserved'
  | 'duplicate'
  | 'rejected'
  | 'credential_excluded'

export type MigrationTargetStatus = 'created' | 'reused' | 'candidate' | 'retained'

export type MigrationTarget = {
  readonly kind: string
  readonly id: string
  readonly status: MigrationTargetStatus
  readonly rollback: 'removed' | 'retained' | 'not_applicable'
}

export type MigrationMetrics = Readonly<Record<string, number>>

export type MigrationFileReport = {
  readonly sourceKey: string
  readonly kind: MigrationSourceKind
  readonly digest: string
  readonly bytes: number
  readonly extension: string
  readonly disposition: MigrationDisposition
  readonly reasonCodes: readonly string[]
  readonly artifactKind: 'raw' | 'sanitized' | 'quarantine' | 'none'
}

export type MigrationMappingReport = {
  readonly sourceKey: string
  readonly sourceKind: MigrationSourceKind
  readonly sourceDigest: string
  readonly targetKind: string
  readonly targetId: string
  readonly status: MigrationTargetStatus
  readonly reasonCodes: readonly string[]
}

export type MigrationUnitReport = {
  readonly id: string
  readonly kind: MigrationSourceKind
  readonly workbench: MigrationWorkbench
  readonly status: MigrationDisposition
  readonly sourceDigest: string
  readonly sourceFileCount: number
  readonly metrics: MigrationMetrics
  readonly targets: readonly MigrationTarget[]
  readonly missingReferenceDigests: readonly string[]
  readonly unmappedFields: readonly string[]
  readonly reasonCodes: readonly string[]
  readonly originalPreserved: boolean
}

export type MigrationCheckReport = {
  readonly id: string
  readonly status: 'passed' | 'failed' | 'skipped'
  readonly expected: number | null
  readonly actual: number | null
  readonly detail: string
}

export type MigrationSummary = {
  readonly files: number
  readonly bytes: number
  readonly units: number
  readonly mapped: number
  readonly rawPreserved: number
  readonly duplicates: number
  readonly rejected: number
  readonly credentialsExcluded: number
  readonly targetsCreated: number
  readonly targetsRetained: number
  readonly missingReferences: number
}

export type MigrationRunSummary = {
  readonly files: number
  readonly mapped: number
  readonly rawPreserved: number
  readonly duplicates: number
  readonly rejected: number
  readonly credentialsExcluded: number
  readonly targetsCreated: number
  readonly targetsReused: number
  readonly targetsCandidate: number
}

export type MigrationRollbackTarget = {
  readonly kind: string
  readonly id: string
  readonly status: 'removed' | 'retained'
  readonly reasonCodes: readonly string[]
  readonly sourceKeys: readonly string[]
}

export type MigrationRollbackReport = {
  readonly removed: number
  readonly retained: number
  readonly releasedObjects: number
  readonly retainedHolds: number
  readonly targets: readonly MigrationRollbackTarget[]
}

export type MigrationReport = {
  readonly schemaVersion: typeof ORIGINAL_MIGRATION_SCHEMA
  readonly batchId: string
  readonly command: MigrationCommand
  readonly generatedAt: string
  readonly sourceDigest: string
  readonly privacy: {
    readonly contentIncluded: false
    readonly absolutePathsIncluded: false
    readonly credentialValuesIncluded: false
  }
  readonly summary: MigrationSummary
  readonly thisRun: MigrationRunSummary
  readonly units: readonly MigrationUnitReport[]
  readonly files: readonly MigrationFileReport[]
  readonly mappings: readonly MigrationMappingReport[]
  readonly failures: readonly {
    readonly sourceKey: string
    readonly code: string
  }[]
  readonly retainedOriginals: readonly {
    readonly sourceKey: string
    readonly digest: string
    readonly kind: MigrationSourceKind
    readonly reasonCodes: readonly string[]
  }[]
  readonly checks: readonly MigrationCheckReport[]
  readonly rollback?: MigrationRollbackReport
}

export type MigrationScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly userId: string
  readonly ownerNamespaces?: {
    readonly ic?: string
    readonly cy?: string
    readonly jm?: string
  }
}

export function ownerNamespaceFor(scope: MigrationScope, workbench: 'ic' | 'cy' | 'jm'): string {
  return scope.ownerNamespaces?.[workbench] ?? scope.ownerNamespace
}

export type MigrationPaths = {
  readonly ledgerFile: string
  readonly artifactsDir: string
  readonly objectStoreDir: string
}

export type MigrationRequest = {
  readonly sources: readonly string[]
  readonly scope: MigrationScope
  readonly paths: MigrationPaths
  readonly batchId?: string
  readonly projectMappings?: readonly MigrationProjectMapping[]
  readonly icOwnerMapDigest?: string
}

export type BatchStatus = 'planned' | 'applying' | 'applied' | 'partial' | 'rolled_back' | 'verified'

export type BatchRecord = {
  readonly id: string
  readonly status: BatchStatus
  readonly sourceDigest: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly userId: string
  readonly scopeFingerprint: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type StoredItem = MigrationFileReport & {
  readonly batchId: string
  readonly targetKind: string | null
  readonly targetId: string | null
  readonly errorCode: string | null
}

export type ArtifactRecord = {
  readonly digest: string
  readonly bytes: number
  readonly storageKind: 'raw' | 'sanitized' | 'quarantine'
  readonly credentialBearing: boolean
}

export type StoredMapping = MigrationMappingReport & {
  readonly batchId: string
  readonly createdAt: string
}

export type TargetEvidence = {
  readonly batchId: string
  readonly targetKind: string
  readonly targetId: string
  readonly fingerprint: string
  readonly sourceDigest: string
  readonly capturedAt: string
}

export type RollbackResult = {
  readonly batchId: string
  readonly targetKind: string
  readonly targetId: string
  readonly status: 'removed' | 'retained'
  readonly reasonCodes: readonly string[]
  readonly createdAt: string
}
