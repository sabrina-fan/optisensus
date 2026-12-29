import type { Adapter, AdapterResult } from './adapter-types.ts'
import { rejectedResult } from './adapter-util.ts'
import type { CatalogFile, CatalogUnit } from './catalog-types.ts'
import { runCyBookAdapter } from './cy-adapter.ts'
import type { MigrationRunOptions } from './engine-types.ts'
import { runIcAdapter } from './ic-adapter.ts'
import { runIcLargeAdapter } from './ic-large-adapter.ts'
import { runJmAdapter } from './jm-adapter.ts'
import {
  runCyJobAdapter,
  runCyStudioProjectAdapter,
  runPopostZipAdapter,
  runRemakeZipAdapter,
  runStandaloneMediaAdapter,
} from './legacy-adapter.ts'
import type { MigrationLedger } from './ledger.ts'
import { runScriptVideoAdapter } from './script-video-adapter.ts'
import {
  ownerNamespaceFor,
  type BatchRecord,
  type MigrationCommand,
  type MigrationDisposition,
  type MigrationFileReport,
  type MigrationProjectMapping,
  type MigrationRequest,
  type MigrationRunSummary,
  type MigrationSourceKind,
  type MigrationTargetStatus,
  type MigrationUnitReport,
} from './types.ts'
import { digestJson, sha256 } from './util.ts'

export const UNIT_PRIORITY: Readonly<Record<MigrationSourceKind, number>> = {
  'jm-library': 0,
  'jm-task': 1,
  'jm-output': 5,
  'ic-zip': 2,
  'ic-sqlite': 2,
  'ic-personal-zip': 2,
  'cy-book-dir': 3,
  'cy-studio-project': 4,
  'cy-job': 4,
  'script-video': 4,
  'popost-zip': 4,
  'popost-media': 5,
  'remake-zip': 4,
  'remake-media': 5,
  'jm-auxiliary': 5,
  'raw-file': 6,
}

const BUILTIN_ADAPTERS: Readonly<Partial<Record<MigrationSourceKind, Adapter>>> = {
  'ic-zip': runIcLargeAdapter,
  'ic-sqlite': runIcAdapter,
  'cy-book-dir': runCyBookAdapter,
  'cy-studio-project': runCyStudioProjectAdapter,
  'cy-job': runCyJobAdapter,
  'jm-task': runJmAdapter,
  'jm-library': runJmAdapter,
  'jm-output': runJmAdapter,
  'jm-auxiliary': runJmAdapter,
  'script-video': runScriptVideoAdapter,
  'popost-zip': runPopostZipAdapter,
  'popost-media': runStandaloneMediaAdapter,
  'remake-zip': runRemakeZipAdapter,
  'remake-media': runStandaloneMediaAdapter,
}

export function adapterOf(kind: MigrationSourceKind, overrides: MigrationRunOptions['adapters']): Adapter {
  const override = overrides?.[kind]
  if (override !== undefined) return override
  const builtin = BUILTIN_ADAPTERS[kind]
  if (builtin !== undefined) return builtin
  return async (context) => rejectedResult({ unit: context.unit, reasonCodes: ['UNSUPPORTED_SOURCE_KIND'] })
}

function normalizedProjectMappings(
  mappings: readonly MigrationProjectMapping[] | undefined,
): readonly MigrationProjectMapping[] {
  return [...(mappings ?? [])]
    .map((mapping) => ({
      workbench: mapping.workbench,
      sourceKind: mapping.sourceKind,
      sourceProjectId: mapping.sourceProjectId,
      ...(mapping.sourceDigest !== undefined && { sourceDigest: mapping.sourceDigest }),
      projectId: mapping.projectId,
    }))
    .sort((left, right) =>
      `${left.workbench}\u0000${left.sourceKind}\u0000${left.sourceProjectId}\u0000${left.projectId}`.localeCompare(
        `${right.workbench}\u0000${right.sourceKind}\u0000${right.sourceProjectId}\u0000${right.projectId}`,
      ),
    )
}

function scopeFingerprintOf(request: MigrationRequest): string {
  return digestJson({
    workspaceId: request.scope.workspaceId,
    ownerNamespace: request.scope.ownerNamespace,
    userId: request.scope.userId,
    ownerNamespaces: {
      ic: ownerNamespaceFor(request.scope, 'ic'),
      cy: ownerNamespaceFor(request.scope, 'cy'),
      jm: ownerNamespaceFor(request.scope, 'jm'),
    },
    projectMappings: normalizedProjectMappings(request.projectMappings),
    icOwnerMapDigest: request.icOwnerMapDigest,
  })
}

export function batchIdFor(request: MigrationRequest, sourceDigest: string): string {
  if (request.batchId !== undefined) return request.batchId
  return `mig_${sha256(`${sourceDigest}\u0000${scopeFingerprintOf(request)}`).slice(0, 24)}`
}

const TARGET_STATUS_RANK: Readonly<Record<MigrationTargetStatus, number>> = {
  retained: 1,
  candidate: 2,
  reused: 3,
  created: 4,
}

export type RunAccumulator = {
  files: number
  mapped: number
  rawPreserved: number
  duplicates: number
  rejected: number
  credentialsExcluded: number
  targets: Map<string, MigrationTargetStatus>
}

export function runAccumulator(): RunAccumulator {
  return {
    files: 0,
    mapped: 0,
    rawPreserved: 0,
    duplicates: 0,
    rejected: 0,
    credentialsExcluded: 0,
    targets: new Map(),
  }
}

export function emptyRunSummary(): MigrationRunSummary {
  return {
    files: 0,
    mapped: 0,
    rawPreserved: 0,
    duplicates: 0,
    rejected: 0,
    credentialsExcluded: 0,
    targetsCreated: 0,
    targetsReused: 0,
    targetsCandidate: 0,
  }
}

export function runSummaryOf(run: RunAccumulator): MigrationRunSummary {
  const counts = new Map<MigrationTargetStatus, number>()
  for (const status of run.targets.values()) counts.set(status, (counts.get(status) ?? 0) + 1)
  return {
    files: run.files,
    mapped: run.mapped,
    rawPreserved: run.rawPreserved,
    duplicates: run.duplicates,
    rejected: run.rejected,
    credentialsExcluded: run.credentialsExcluded,
    targetsCreated: counts.get('created') ?? 0,
    targetsReused: counts.get('reused') ?? 0,
    targetsCandidate: counts.get('candidate') ?? 0,
  }
}

export function accumulateRunResult(run: RunAccumulator, result: AdapterResult): void {
  for (const outcome of result.fileOutcomes) {
    run.files += 1
    if (outcome.disposition === 'mapped') run.mapped += 1
    else if (outcome.disposition === 'raw_preserved') run.rawPreserved += 1
    else if (outcome.disposition === 'duplicate') run.duplicates += 1
    else if (outcome.disposition === 'rejected') run.rejected += 1
    else if (outcome.disposition === 'credential_excluded') run.credentialsExcluded += 1
  }
  for (const mapping of result.mappings) {
    const key = `${mapping.targetKind}:${mapping.targetId}`
    const existing = run.targets.get(key)
    if (existing === undefined || TARGET_STATUS_RANK[mapping.status] > TARGET_STATUS_RANK[existing]) {
      run.targets.set(key, mapping.status)
    }
  }
}

function plannedFile(file: CatalogFile): MigrationFileReport {
  if (file.credentialBearing) {
    return {
      sourceKey: file.sourceKey,
      kind: file.kind,
      digest: file.digest,
      bytes: file.bytes,
      extension: file.extension,
      disposition: 'credential_excluded',
      reasonCodes: ['CREDENTIAL_BEARING_EXCLUDED', 'ORIGINAL_QUARANTINED'],
      artifactKind: 'quarantine',
    }
  }
  if (file.rejectedCode !== null) {
    return {
      sourceKey: file.sourceKey,
      kind: file.kind,
      digest: file.digest,
      bytes: file.bytes,
      extension: file.extension,
      disposition: 'rejected',
      reasonCodes: [file.rejectedCode, 'ORIGINAL_PRESERVED'],
      artifactKind: 'none',
    }
  }
  return {
    sourceKey: file.sourceKey,
    kind: file.kind,
    digest: file.digest,
    bytes: file.bytes,
    extension: file.extension,
    disposition: 'raw_preserved',
    reasonCodes: ['ORIGINAL_PRESERVED'],
    artifactKind: 'raw',
  }
}

function plannedFiles(files: readonly CatalogFile[]): MigrationFileReport[] {
  return files.map(plannedFile)
}

export function unitDigest(unit: CatalogUnit): string {
  return digestJson(
    unit.files
      .map((file) => ({ sourceKey: file.sourceKey, digest: file.digest }))
      .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey)),
  )
}

function assertCommandAllowed(command: MigrationCommand, existing: BatchRecord | null) {
  if (command === 'plan') return
  if (command === 'apply') {
    if (existing?.status === 'rolled_back') throw new Error('MIGRATION_BATCH_ROLLED_BACK')
    return
  }
  if (existing === null) throw new Error('MIGRATION_BATCH_NOT_FOUND')
  if (command === 'report') return
  if (existing.status === 'planned') throw new Error('MIGRATION_BATCH_NOT_APPLIED')
  if (command === 'verify' && existing.status === 'applying') throw new Error('MIGRATION_BATCH_INCOMPLETE')
}

export function ensureBatch(input: {
  ledger: MigrationLedger
  request: MigrationRequest
  sourceDigest: string
  files: readonly CatalogFile[]
  command: MigrationCommand
}): BatchRecord {
  const { ledger, request, sourceDigest, files, command } = input
  const id = batchIdFor(request, sourceDigest)
  const existing = ledger.getBatch(id)
  const scopeFingerprint = scopeFingerprintOf(request)
  if (existing !== null) assertBatchScope(existing, request, sourceDigest, scopeFingerprint)
  assertCommandAllowed(command, existing)
  const batch =
    existing ??
    ledger.createBatch({
      id,
      sourceDigest,
      workspaceId: request.scope.workspaceId,
      ownerNamespace: request.scope.ownerNamespace,
      userId: request.scope.userId,
      scopeFingerprint,
    })
  if ((command === 'plan' && batch.status === 'planned') || existing === null) {
    ledger.replacePlan({ batchId: id, files: plannedFiles(files), artifacts: [] })
  }
  return batch
}

function assertBatchScope(
  existing: BatchRecord,
  request: MigrationRequest,
  sourceDigest: string,
  scopeFingerprint: string,
): void {
  if (existing.scopeFingerprint === null) throw new Error('MIGRATION_BATCH_SCOPE_UNVERIFIED')
  if (
    existing.workspaceId !== request.scope.workspaceId ||
    existing.ownerNamespace !== request.scope.ownerNamespace ||
    existing.userId !== request.scope.userId ||
    existing.scopeFingerprint !== scopeFingerprint
  ) {
    throw new Error('MIGRATION_BATCH_SCOPE_CONFLICT')
  }
  if (existing.sourceDigest !== sourceDigest) throw new Error('MIGRATION_BATCH_SOURCE_CONFLICT')
}

function unitStatus(credentials: number, rejected: number, total: number): MigrationDisposition {
  if (total > 0 && credentials === total) return 'credential_excluded'
  if (total > 0 && rejected === total) return 'rejected'
  return 'raw_preserved'
}

export function plannedUnitReport(unit: CatalogUnit): MigrationUnitReport {
  const credentials = unit.files.filter((file) => file.credentialBearing).length
  const rejected = unit.files.filter((file) => file.rejectedCode !== null).length
  return {
    id: unit.id,
    kind: unit.kind,
    workbench: unit.workbench,
    status: unitStatus(credentials, rejected, unit.files.length),
    sourceDigest: unitDigest(unit),
    sourceFileCount: unit.files.length,
    metrics: {
      files: unit.files.length,
      bytes: unit.files.reduce((total, file) => total + file.bytes, 0),
      credentials_excluded: credentials,
      rejected,
    },
    targets: [],
    missingReferenceDigests: [],
    unmappedFields: [],
    reasonCodes: [
      'PLAN_ONLY',
      ...(credentials > 0 ? ['CREDENTIAL_BEARING_EXCLUDED'] : []),
      ...(rejected > 0 ? ['REJECTED_FILE_PRESERVED'] : []),
    ],
    originalPreserved: true,
  }
}
