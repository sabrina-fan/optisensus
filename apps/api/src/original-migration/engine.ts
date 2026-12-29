import { randomUUID } from 'node:crypto'
import { verifyJmHistoryCosts } from './jm-history-cost.ts'
import type { Adapter, AdapterContext, AdapterResult, MigrationDeps } from './adapter-types.ts'
import { mappingReport, personalAssetHolderId } from './adapter-types.ts'
import { manifestFile, preservedResult, rejectedResult, safeErrorCode } from './adapter-util.ts'
import { ArtifactStore } from './artifact-store.ts'
import { catalogSources, readVerifiedSourceFile } from './catalog.ts'
import type { CatalogFile, CatalogUnit } from './catalog-types.ts'
import { assertMigrationPathsIsolated, validateMigrationProjectMappings } from './guardrails.ts'
import { runCyBookAdapter } from './cy-adapter.ts'
import { runIcAdapter } from './ic-adapter.ts'
import { runJmAdapter } from './jm-adapter.ts'
import {
  runCyJobAdapter,
  runCyStudioProjectAdapter,
  runPopostZipAdapter,
  runRemakeZipAdapter,
  runStandaloneMediaAdapter,
} from './legacy-adapter.ts'
import { MigrationLedger } from './ledger.ts'
import { runScriptVideoAdapter } from './script-video-adapter.ts'
import {
  ORIGINAL_MIGRATION_SCHEMA,
  type ArtifactRecord,
  type BatchRecord,
  type MigrationCheckReport,
  type MigrationCommand,
  type MigrationDisposition,
  type MigrationFileReport,
  type MigrationMappingReport,
  type MigrationProjectMapping,
  type MigrationRequest,
  type MigrationReport,
  type MigrationRollbackReport,
  type MigrationRollbackTarget,
  type MigrationRunSummary,
  type MigrationSourceKind,
  type MigrationSummary,
  type MigrationTargetStatus,
  type MigrationUnitReport,
  type StoredItem,
  ownerNamespaceFor,
} from './types.ts'
import { digestJson, sha256 } from './util.ts'

export type MigrationRunOptions = {
  readonly adapters?: Partial<Record<MigrationSourceKind, Adapter>>
  readonly owner?: string
  readonly leaseTtlMs?: number
}

const UNIT_PRIORITY: Readonly<Record<MigrationSourceKind, number>> = {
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

function adapterOf(kind: MigrationSourceKind, overrides: MigrationRunOptions['adapters']): Adapter {
  const override = overrides?.[kind]
  if (override !== undefined) return override
  if (kind === 'ic-zip' || kind === 'ic-sqlite') return runIcAdapter
  if (kind === 'cy-book-dir') return runCyBookAdapter
  if (kind === 'cy-studio-project') return runCyStudioProjectAdapter
  if (kind === 'cy-job') return runCyJobAdapter
  if (kind === 'jm-task' || kind === 'jm-library' || kind === 'jm-output' || kind === 'jm-auxiliary')
    return runJmAdapter
  if (kind === 'script-video') return runScriptVideoAdapter
  if (kind === 'popost-zip') return runPopostZipAdapter
  if (kind === 'remake-zip') return runRemakeZipAdapter
  if (kind === 'popost-media' || kind === 'remake-media') return runStandaloneMediaAdapter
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
  })
}

function batchIdFor(request: MigrationRequest, sourceDigest: string): string {
  if (request.batchId !== undefined) return request.batchId
  return `mig_${sha256(`${sourceDigest}\u0000${scopeFingerprintOf(request)}`).slice(0, 24)}`
}

const TARGET_STATUS_RANK: Readonly<Record<MigrationTargetStatus, number>> = {
  retained: 1,
  candidate: 2,
  reused: 3,
  created: 4,
}

type RunAccumulator = {
  files: number
  mapped: number
  rawPreserved: number
  duplicates: number
  rejected: number
  credentialsExcluded: number
  targets: Map<string, MigrationTargetStatus>
}

function runAccumulator(): RunAccumulator {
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

function emptyRunSummary(): MigrationRunSummary {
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

function runSummaryOf(run: RunAccumulator): MigrationRunSummary {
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

function accumulateRunResult(run: RunAccumulator, result: AdapterResult): void {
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

function plannedFiles(files: readonly CatalogFile[]): MigrationFileReport[] {
  return files.map((file) => {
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
  })
}

function unitDigest(unit: CatalogUnit): string {
  return digestJson(
    unit.files
      .map((file) => ({ sourceKey: file.sourceKey, digest: file.digest }))
      .sort((left, right) => left.sourceKey.localeCompare(right.sourceKey)),
  )
}

function ensureBatch(input: {
  ledger: MigrationLedger
  request: MigrationRequest
  sourceDigest: string
  files: readonly CatalogFile[]
  replacePlan: boolean
}): BatchRecord {
  const { ledger, request, sourceDigest, files, replacePlan } = input
  const id = batchIdFor(request, sourceDigest)
  const existing = ledger.getBatch(id)
  const scopeFingerprint = scopeFingerprintOf(request)
  if (existing !== null) {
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
  if (replacePlan || (existing === null && ledger.listItems(id).length === 0)) {
    ledger.replacePlan({ batchId: id, files: plannedFiles(files), artifacts: [] })
  }
  return batch
}

async function archiveFile(input: {
  file: CatalogFile
  artifacts: ArtifactStore
  ledger: MigrationLedger
  batchId: string
}): Promise<ArtifactRecord | null> {
  const { file, artifacts, ledger, batchId } = input
  if (file.rejectedCode !== null) {
    ledger.updateItemArtifact({ batchId, sourceKey: file.sourceKey, artifactKind: 'none' })
    return null
  }
  const bytes = await readVerifiedSourceFile(file)
  const record = await artifacts.put(
    file.credentialBearing ? 'quarantine' : 'raw',
    bytes,
    file.credentialBearing,
  )
  ledger.updateItemArtifact({ batchId, sourceKey: file.sourceKey, artifactKind: record.storageKind })
  return record
}

function unitReport(input: {
  unit: CatalogUnit
  result: AdapterResult
  status: MigrationDisposition
  files: readonly CatalogFile[]
}): MigrationUnitReport {
  const { unit, result, status, files } = input
  return {
    id: unit.id,
    kind: unit.kind,
    workbench: unit.workbench,
    status,
    sourceDigest: unitDigest(unit),
    sourceFileCount: files.length,
    metrics: result.metrics,
    targets: result.targets,
    missingReferenceDigests: result.missingReferenceDigests,
    unmappedFields: result.unmappedFields,
    reasonCodes: result.reasonCodes,
    originalPreserved: result.originalPreserved,
  }
}

function plannedUnitReport(unit: CatalogUnit): MigrationUnitReport {
  const credentials = unit.files.filter((file) => file.credentialBearing).length
  const rejected = unit.files.filter((file) => file.rejectedCode !== null).length
  const status: MigrationDisposition =
    credentials === unit.files.length && unit.files.length > 0
      ? 'credential_excluded'
      : rejected === unit.files.length && unit.files.length > 0
        ? 'rejected'
        : 'raw_preserved'
  return {
    id: unit.id,
    kind: unit.kind,
    workbench: unit.workbench,
    status,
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

function resultForFiles(input: {
  unit: CatalogUnit
  result: AdapterResult
  duplicateKeys: ReadonlySet<string>
  failures: Map<string, string>
}): AdapterResult {
  const { unit, result, duplicateKeys, failures } = input
  const outcomeByKey = new Map(result.fileOutcomes.map((outcome) => [outcome.sourceKey, outcome]))
  const fileOutcomes = unit.files.map((file) => {
    const original = outcomeByKey.get(file.sourceKey)
    if (file.credentialBearing) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'credential_excluded' as const,
        reasonCodes: ['CREDENTIAL_BEARING_EXCLUDED', 'ORIGINAL_QUARANTINED'],
      }
    }
    if (file.rejectedCode !== null) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'rejected' as const,
        reasonCodes: [file.rejectedCode, 'ORIGINAL_PRESERVED'],
      }
    }
    if (duplicateKeys.has(file.sourceKey)) {
      return {
        sourceKey: file.sourceKey,
        disposition: 'duplicate' as const,
        reasonCodes: [...(original?.reasonCodes ?? []), 'DUPLICATE_TARGET_BYTES'],
        ...(original?.targetKind === undefined ? {} : { targetKind: original.targetKind }),
        ...(original?.targetId === undefined ? {} : { targetId: original.targetId }),
      }
    }
    if (original !== undefined) return original
    const error = failures.get(file.sourceKey)
    return {
      sourceKey: file.sourceKey,
      disposition: error === undefined ? ('raw_preserved' as const) : ('rejected' as const),
      reasonCodes: error === undefined ? ['ORIGINAL_PRESERVED'] : [error, 'ORIGINAL_PRESERVED'],
    }
  })
  return { ...result, fileOutcomes }
}

function duplicateFileKeys(
  unit: CatalogUnit,
  result: AdapterResult,
  seenTargets: Map<string, string>,
): Set<string> {
  const duplicates = new Set<string>()
  const digestByKey = new Map(unit.files.map((file) => [file.sourceKey, file.digest]))
  for (const mapping of result.mappings) {
    const key = `${mapping.targetKind}:${mapping.targetId}`
    const previous = seenTargets.get(key)
    const current = digestByKey.get(mapping.sourceKey) ?? unitDigest(unit)
    if (previous !== undefined && previous === current) duplicates.add(mapping.sourceKey)
    else seenTargets.set(key, current)
  }
  return duplicates
}

function persistAdapterResult(input: {
  ledger: MigrationLedger
  batchId: string
  unit: CatalogUnit
  result: AdapterResult
  duplicateKeys: ReadonlySet<string>
  errorCode: string | null
}): void {
  const { ledger, batchId, unit, result, duplicateKeys, errorCode } = input
  const outcomeByKey = new Map(result.fileOutcomes.map((outcome) => [outcome.sourceKey, outcome]))
  const fileByKey = new Map(unit.files.map((file) => [file.sourceKey, file]))
  for (const file of unit.files) {
    const outcome = outcomeByKey.get(file.sourceKey) ?? {
      sourceKey: file.sourceKey,
      disposition: 'raw_preserved' as const,
      reasonCodes: ['ORIGINAL_PRESERVED'],
    }
    ledger.updateItem({
      batchId,
      sourceKey: file.sourceKey,
      disposition: duplicateKeys.has(file.sourceKey) ? 'duplicate' : outcome.disposition,
      reasonCodes: outcome.reasonCodes,
      ...(outcome.targetKind === undefined ? {} : { targetKind: outcome.targetKind }),
      ...(outcome.targetId === undefined ? {} : { targetId: outcome.targetId }),
      ...(errorCode === null ? {} : { errorCode }),
    })
  }
  for (const mapping of result.mappings) {
    const source = fileByKey.get(mapping.sourceKey) ?? manifestFile(unit)
    if (source.credentialBearing) continue
    const report = mappingReport({
      sourceKey: source.sourceKey,
      sourceKind: source.kind,
      sourceDigest: source.digest,
      mapping,
    })
    ledger.recordMapping({ batchId, mapping: report })
  }
}

const REMOVABLE_TARGET_KINDS = new Set(['canvas_project', 'prompt', 'jm_library', 'personal_asset'])

const RETAINED_TARGET_REASONS: Readonly<Record<string, readonly string[]>> = {
  cy_studio_import: ['CY_STUDIO_IMPORT_HAS_NO_DELETE', 'IMPORT_RECORD_RETAINED'],
}

type TargetSnapshot = {
  readonly fingerprint: string
  readonly version: number | null
  readonly activeReferences?: number
  readonly assetVersionId?: string | null
}

async function readTargetSnapshot(input: {
  targetKind: string
  targetId: string
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<TargetSnapshot | null> {
  const { targetKind, targetId, request, deps } = input
  if (targetKind === 'canvas_project') {
    if (deps.canvas === undefined) return null
    const project = await deps.canvas.open({
      scope: {
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
        workbench: 'ic',
      },
      projectId: targetId,
    })
    return {
      version: project.version,
      fingerprint: digestJson({
        id: project.id,
        name: project.name,
        version: project.version,
        status: project.status,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        deletedAt: project.deletedAt,
        document: project.document,
      }),
    }
  }
  if (targetKind === 'prompt') {
    if (deps.prompts === undefined) return null
    const prompt = await deps.prompts.getPrompt({
      scope: {
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
        workbench: 'ic',
        canManage: true,
      },
      promptId: targetId,
    })
    return {
      version: prompt.version,
      fingerprint: digestJson({
        id: prompt.id,
        title: prompt.title,
        promptText: prompt.promptText,
        categoryCode: prompt.categoryCode,
        tags: prompt.tags,
        coverUrl: prompt.coverUrl,
        sourceKind: prompt.sourceKind,
        externalKey: prompt.externalKey,
        locallyEdited: prompt.locallyEdited,
        version: prompt.version,
        createdAt: prompt.createdAt,
        updatedAt: prompt.updatedAt,
      }),
    }
  }
  if (targetKind === 'jm_library') {
    if (deps.jm === undefined) return null
    const library = await deps.jm.libraryById(targetId, {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
      workbench: 'jm',
    })
    if (library === null) return null
    return {
      version: null,
      fingerprint: digestJson({
        id: library.id,
        workspaceId: library.workspaceId,
        ownerNamespace: library.ownerNamespace,
        workbench: library.workbench,
        name: library.name,
        purpose: library.purpose,
        authorization: library.authorization,
        assetRevision: library.assetRevision,
        status: library.status,
        createdByUserId: library.createdByUserId,
        createdAt: library.createdAt,
        updatedAt: library.updatedAt,
      }),
    }
  }
  if (targetKind === 'personal_asset') {
    if (deps.personalAssets === undefined) return null
    const entry = await deps.personalAssets.entry(
      {
        userId: request.scope.userId,
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
        workbench: 'ic',
      },
      targetId,
    )
    if (entry === null) return null
    return {
      version: null,
      activeReferences: entry.references.filter((reference) => reference.state === 'active').length,
      assetVersionId: entry.assetVersionId,
      fingerprint: digestJson({
        id: entry.id,
        kind: entry.kind,
        title: entry.title,
        content: entry.content,
        assetVersionId: entry.assetVersionId,
        tags: entry.tags,
        category: entry.category,
        source: entry.source,
        metadata: entry.metadata,
        status: entry.status,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        deletedAt: entry.deletedAt,
        file: entry.file,
        references: entry.references,
      }),
    }
  }
  return null
}

async function recordRollbackEvidence(input: {
  ledger: MigrationLedger
  batchId: string
  unit: CatalogUnit
  result: AdapterResult
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<void> {
  const { ledger, batchId, unit, result, request, deps } = input
  const seen = new Set<string>()
  for (const mapping of result.mappings) {
    if (mapping.status !== 'created' || !REMOVABLE_TARGET_KINDS.has(mapping.targetKind)) continue
    const key = `${mapping.targetKind}:${mapping.targetId}`
    if (seen.has(key)) continue
    seen.add(key)
    try {
      const snapshot = await readTargetSnapshot({
        targetKind: mapping.targetKind,
        targetId: mapping.targetId,
        request,
        deps,
      })
      if (snapshot === null) continue
      const source = unit.files.find((file) => file.sourceKey === mapping.sourceKey)
      ledger.recordTargetEvidence({
        batchId,
        targetKind: mapping.targetKind,
        targetId: mapping.targetId,
        fingerprint: snapshot.fingerprint,
        sourceDigest: source?.digest ?? unitDigest(unit),
        capturedAt: (deps.now?.() ?? new Date()).toISOString(),
      })
    } catch {
      // Evidence capture is conservative: a missing snapshot makes rollback retain the target.
    }
  }
}

async function applyUnit(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batchId: string
  unit: CatalogUnit
  sourceFiles: readonly CatalogFile[]
  request: MigrationRequest
  deps: MigrationDeps
  adapters: MigrationRunOptions['adapters']
  seenTargets: Map<string, string>
  owner: string
  leaseTtlMs: number
  run: RunAccumulator
}): Promise<MigrationUnitReport> {
  const {
    ledger,
    artifacts,
    batchId,
    unit,
    sourceFiles,
    request,
    deps,
    adapters,
    seenTargets,
    owner,
    leaseTtlMs,
    run,
  } = input
  const manifest = manifestFile(unit)
  const lease = ledger.claimLease({ batchId, itemKey: unit.id, owner, ttlMs: leaseTtlMs })
  if (lease === null) {
    ledger.updateItem({
      batchId,
      sourceKey: manifest.sourceKey,
      disposition: 'rejected',
      reasonCodes: ['LEASE_BUSY', 'ORIGINAL_PRESERVED'],
      errorCode: 'LEASE_BUSY',
    })
    const result = rejectedResult({ unit, reasonCodes: ['LEASE_BUSY', 'ORIGINAL_PRESERVED'] })
    accumulateRunResult(run, result)
    return unitReport({ unit, result, status: 'rejected', files: unit.files })
  }
  try {
    ledger.checkpoint({
      batchId,
      itemKey: unit.id,
      stage: 'apply',
      state: 'started',
      detail: { files: unit.files.length },
    })
    for (const file of unit.files) {
      await archiveFile({ file, artifacts, ledger, batchId })
    }
    let result: AdapterResult
    let errorCode: string | null = null
    try {
      const safeFiles = unit.files.filter((file) => !file.credentialBearing && file.rejectedCode === null)
      if (safeFiles.length === 0) {
        const rejectedCodes = [
          ...new Set(unit.files.flatMap((file) => (file.rejectedCode === null ? [] : [file.rejectedCode]))),
        ]
        result =
          rejectedCodes.length > 0
            ? rejectedResult({
                unit,
                reasonCodes: [...rejectedCodes, 'ORIGINAL_PRESERVED'],
              })
            : preservedResult({
                unit,
                reasonCodes: ['CREDENTIAL_BEARING_EXCLUDED', 'ORIGINAL_QUARANTINED'],
                credentialBearing: true,
              })
      } else {
        const manifest =
          safeFiles.find((file) => file.sourceKey === unit.manifest?.sourceKey) ?? safeFiles[0] ?? null
        const adapterUnit: CatalogUnit =
          safeFiles.length === unit.files.length
            ? unit
            : { ...unit, files: safeFiles, manifest, credentialBearing: false }
        const context: AdapterContext = {
          unit: adapterUnit,
          sourceFiles,
          batchId,
          scope: request.scope,
          paths: request.paths,
          projectMappings: request.projectMappings ?? [],
          deps,
          artifacts,
          now: deps.now?.() ?? new Date(),
        }
        result = await adapterOf(unit.kind, adapters)(context)
      }
    } catch (error) {
      errorCode = safeErrorCode(error)
      result = rejectedResult({ unit, reasonCodes: [errorCode, 'ORIGINAL_RETAINED'] })
    }
    const duplicateKeys = duplicateFileKeys(unit, result, seenTargets)
    result = resultForFiles({ unit, result, duplicateKeys, failures: new Map() })
    persistAdapterResult({ ledger, batchId, unit, result, duplicateKeys, errorCode })
    accumulateRunResult(run, result)
    await recordRollbackEvidence({ ledger, batchId, unit, result, request, deps })
    const mapped = result.fileOutcomes.some((outcome) => outcome.disposition === 'mapped')
    const duplicate = result.fileOutcomes.some((outcome) => outcome.disposition === 'duplicate')
    const status: MigrationDisposition = mapped
      ? 'mapped'
      : duplicate &&
          result.fileOutcomes.every(
            (outcome) => outcome.disposition === 'duplicate' || outcome.disposition === 'raw_preserved',
          )
        ? 'duplicate'
        : result.status
    ledger.checkpoint({
      batchId,
      itemKey: unit.id,
      stage: 'apply',
      state: errorCode === null ? 'completed' : 'failed',
      detail: { errorCode: errorCode ?? '' },
    })
    return unitReport({ unit, result, status, files: unit.files })
  } catch (error) {
    const code = safeErrorCode(error)
    for (const file of unit.files) {
      ledger.updateItem({
        batchId,
        sourceKey: file.sourceKey,
        disposition: 'rejected',
        reasonCodes: [code, 'ORIGINAL_RETAINED'],
        errorCode: code,
      })
    }
    ledger.checkpoint({
      batchId,
      itemKey: unit.id,
      stage: 'apply',
      state: 'failed',
      detail: { errorCode: code },
    })
    const result = rejectedResult({ unit, reasonCodes: [code, 'ORIGINAL_RETAINED'] })
    accumulateRunResult(run, result)
    return unitReport({ unit, result, status: 'rejected', files: unit.files })
  } finally {
    ledger.releaseLease(batchId, unit.id, lease)
  }
}

async function verifyArtifacts(
  artifacts: ArtifactStore,
  records: readonly ArtifactRecord[],
): Promise<number> {
  let verified = 0
  for (const record of records) if (await artifacts.verify(record)) verified += 1
  return verified
}

function referencedArtifacts(items: readonly StoredItem[], all: readonly ArtifactRecord[]): ArtifactRecord[] {
  const digests = new Set(items.filter((item) => item.artifactKind !== 'none').map((item) => item.digest))
  return all.filter((artifact) => digests.has(artifact.digest))
}

async function targetChecks(input: {
  mappings: readonly MigrationMappingReport[]
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<MigrationCheckReport[]> {
  const { mappings, request, deps } = input
  const checks: MigrationCheckReport[] = []
  const created = mappings.filter((mapping) => mapping.status === 'created')
  const canvas = created.filter((mapping) => mapping.targetKind === 'canvas_project')
  if (canvas.length > 0 && deps.canvas !== undefined) {
    let found = 0
    for (const mapping of canvas) {
      const scope = {
        workspaceId: request.scope.workspaceId,
        ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
        workbench: 'ic' as const,
      }
      if (
        await deps.canvas.open({ scope, projectId: mapping.targetId }).then(
          () => true,
          () => false,
        )
      )
        found += 1
    }
    checks.push({
      id: 'target_canvas_projects',
      status: found === canvas.length ? 'passed' : 'failed',
      expected: canvas.length,
      actual: found,
      detail: 'created canvas targets readable',
    })
  }
  const prompts = created.filter((mapping) => mapping.targetKind === 'prompt')
  if (prompts.length > 0 && deps.prompts !== undefined) {
    let found = 0
    const scope = {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
      workbench: 'ic' as const,
      canManage: true,
    }
    for (const mapping of prompts) {
      if (
        await deps.prompts.getPrompt({ scope, promptId: mapping.targetId }).then(
          () => true,
          () => false,
        )
      )
        found += 1
    }
    checks.push({
      id: 'target_prompts',
      status: found === prompts.length ? 'passed' : 'failed',
      expected: prompts.length,
      actual: found,
      detail: 'created prompt targets readable',
    })
  }
  const books = created.filter((mapping) => mapping.targetKind === 'book')
  if (books.length > 0 && deps.books !== undefined) {
    let found = 0
    const scope = {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'cy'),
      workbench: 'cy' as const,
    }
    for (const mapping of books) if ((await deps.books.detail(scope, mapping.targetId)) !== null) found += 1
    checks.push({
      id: 'target_books',
      status: found === books.length ? 'passed' : 'failed',
      expected: books.length,
      actual: found,
      detail: 'created book targets readable',
    })
  }
  const libraries = created.filter((mapping) => mapping.targetKind === 'jm_library')
  if (libraries.length > 0 && deps.jm !== undefined) {
    let found = 0
    const scope = {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
      workbench: 'jm' as const,
    }
    for (const mapping of libraries)
      if ((await deps.jm.libraryById(mapping.targetId, scope)) !== null) found += 1
    checks.push({
      id: 'target_jm_libraries',
      status: found === libraries.length ? 'passed' : 'failed',
      expected: libraries.length,
      actual: found,
      detail: 'created JM library targets readable',
    })
  }
  const personalAssets = created.filter((mapping) => mapping.targetKind === 'personal_asset')
  if (personalAssets.length > 0) {
    let found = 0
    const scope = {
      userId: request.scope.userId,
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
      workbench: 'ic' as const,
    }
    for (const mapping of personalAssets) {
      if ((await deps.personalAssets?.entry(scope, mapping.targetId).catch(() => null)) != null) found += 1
    }
    checks.push({
      id: 'target_personal_assets',
      status: found === personalAssets.length ? 'passed' : 'failed',
      expected: personalAssets.length,
      actual: found,
      detail: 'created personal asset targets readable for the owning user',
    })
  }
  const studioImports = created.filter((mapping) => mapping.targetKind === 'cy_studio_import')
  if (studioImports.length > 0) {
    let found = 0
    const scope = {
      workspaceId: request.scope.workspaceId,
      ownerNamespace: ownerNamespaceFor(request.scope, 'cy'),
      workbench: 'cy' as const,
    }
    for (const mapping of studioImports) {
      if ((await deps.imports?.importById(mapping.targetId, scope).catch(() => null)) != null) found += 1
    }
    checks.push({
      id: 'target_cy_studio_imports',
      status: found === studioImports.length ? 'passed' : 'failed',
      expected: studioImports.length,
      actual: found,
      detail: 'created CY studio import records readable',
    })
  }
  return checks
}

function summaryOf(
  items: readonly StoredItem[],
  units: readonly MigrationUnitReport[],
  mappings: readonly MigrationMappingReport[],
): MigrationSummary {
  const createdTargets = new Set(
    mappings
      .filter((mapping) => mapping.status === 'created')
      .map((mapping) => `${mapping.targetKind}:${mapping.targetId}`),
  )
  const retainedTargets = new Set(
    mappings
      .filter((mapping) => mapping.status !== 'created')
      .map((mapping) => `${mapping.targetKind}:${mapping.targetId}`),
  )
  return {
    files: items.length,
    bytes: items.reduce((total, item) => total + item.bytes, 0),
    units: units.length,
    mapped: items.filter((item) => item.disposition === 'mapped').length,
    rawPreserved: items.filter((item) => item.disposition === 'raw_preserved').length,
    duplicates: items.filter((item) => item.disposition === 'duplicate').length,
    rejected: items.filter((item) => item.disposition === 'rejected').length,
    credentialsExcluded: items.filter((item) => item.disposition === 'credential_excluded').length,
    targetsCreated: createdTargets.size,
    targetsRetained: retainedTargets.size,
    missingReferences: units.reduce((total, unit) => total + unit.missingReferenceDigests.length, 0),
  }
}

async function buildReport(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  command: MigrationCommand
  request: MigrationRequest
  deps: MigrationDeps
  extraChecks?: readonly MigrationCheckReport[]
  rollback?: MigrationRollbackReport
  thisRun?: MigrationRunSummary
}): Promise<MigrationReport> {
  const {
    ledger,
    artifacts,
    batch,
    command,
    request,
    deps,
    extraChecks = [],
    rollback,
    thisRun = emptyRunSummary(),
  } = input
  const items = ledger.listItems(batch.id)
  const units = ledger.listUnits(batch.id)
  const mappings = ledger.listMappings(batch.id)
  const artifactRecords = referencedArtifacts(items, ledger.listArtifacts())
  const verifiedArtifacts = await verifyArtifacts(artifacts, artifactRecords)
  const failures = [
    ...new Set(
      items
        .filter((item) => item.errorCode !== null)
        .map((item) => `${item.sourceKey}\u0000${item.errorCode}`),
    ),
  ].map((value) => {
    const [sourceKey = '', code = 'MIGRATION_ITEM_FAILED'] = value.split('\u0000')
    return { sourceKey, code }
  })
  const baseChecks: MigrationCheckReport[] = [
    {
      id: 'source_files',
      status: 'passed',
      expected: items.length,
      actual: items.length,
      detail: 'ledger source files',
    },
    {
      id: 'artifact_hashes',
      status: verifiedArtifacts === artifactRecords.length ? 'passed' : 'failed',
      expected: artifactRecords.length,
      actual: verifiedArtifacts,
      detail: 'private raw/quarantine artifact hashes',
    },
    {
      id: 'failed_items',
      status: failures.length === 0 ? 'passed' : 'failed',
      expected: 0,
      actual: failures.length,
      detail: 'failed source items',
    },
  ]
  const targetCheckList = await targetChecks({ mappings, request, deps })
  const holds = deps.platform.batchHoldCount(batch.id)
  baseChecks.push({
    id: 'batch_object_holds',
    status: 'passed',
    expected: null,
    actual: holds,
    detail: 'local object holds owned by batch',
  })
  const evidence = new Set(
    ledger.listTargetEvidence(batch.id).map((item) => `${item.targetKind}:${item.targetId}`),
  )
  const rollbackCapable = mappings.filter(
    (mapping) => mapping.status === 'created' && REMOVABLE_TARGET_KINDS.has(mapping.targetKind),
  )
  if (rollbackCapable.length > 0) {
    const evidenced = rollbackCapable.filter((mapping) =>
      evidence.has(`${mapping.targetKind}:${mapping.targetId}`),
    ).length
    baseChecks.push({
      id: 'rollback_evidence',
      status: evidenced === rollbackCapable.length ? 'passed' : 'failed',
      expected: rollbackCapable.length,
      actual: evidenced,
      detail: 'creation-time evidence for rollback-capable targets',
    })
  }
  const files: MigrationFileReport[] = items.map((item) => ({
    sourceKey: item.sourceKey,
    kind: item.kind,
    digest: item.digest,
    bytes: item.bytes,
    extension: item.extension,
    disposition: item.disposition,
    reasonCodes: item.reasonCodes,
    artifactKind: item.artifactKind,
  }))
  const retainedOriginals = items
    .filter(
      (item) => item.artifactKind !== 'none' && (item.disposition !== 'mapped' || item.errorCode !== null),
    )
    .map((item) => ({
      sourceKey: item.sourceKey,
      digest: item.digest,
      kind: item.kind,
      reasonCodes: item.reasonCodes,
    }))
  return {
    schemaVersion: ORIGINAL_MIGRATION_SCHEMA,
    batchId: batch.id,
    command,
    generatedAt: new Date().toISOString(),
    sourceDigest: batch.sourceDigest,
    privacy: { contentIncluded: false, absolutePathsIncluded: false, credentialValuesIncluded: false },
    summary: summaryOf(items, units, mappings),
    thisRun,
    units,
    files,
    mappings,
    failures,
    retainedOriginals,
    checks: [...baseChecks, ...targetCheckList, ...extraChecks],
    ...(rollback === undefined ? {} : { rollback }),
  }
}

async function applyBatch(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  catalog: Awaited<ReturnType<typeof catalogSources>>
  request: MigrationRequest
  deps: MigrationDeps
  options: MigrationRunOptions
}): Promise<{ units: MigrationUnitReport[]; run: MigrationRunSummary }> {
  const { ledger, artifacts, batch, catalog, request, deps, options } = input
  const owner = options.owner ?? `pid:${process.pid}:${randomUUID()}`
  const leaseTtlMs = options.leaseTtlMs ?? 5 * 60_000
  const seenTargets = new Map<string, string>()
  const run = runAccumulator()
  const units: MigrationUnitReport[] = []
  const ordered = [...catalog.units].sort(
    (left, right) => UNIT_PRIORITY[left.kind] - UNIT_PRIORITY[right.kind] || left.id.localeCompare(right.id),
  )
  for (const unit of ordered) {
    units.push(
      await applyUnit({
        ledger,
        artifacts,
        batchId: batch.id,
        unit,
        sourceFiles: catalog.files,
        request,
        deps,
        adapters: options.adapters,
        seenTargets,
        owner,
        leaseTtlMs,
        run,
      }),
    )
    ledger.saveUnits(batch.id, units)
  }
  ledger.recordArtifacts(artifacts.listRecords())
  return { units, run: runSummaryOf(run) }
}

async function rollbackBatch(input: {
  ledger: MigrationLedger
  batch: BatchRecord
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<{ checks: MigrationCheckReport[]; rollback: MigrationRollbackReport }> {
  const { ledger, batch, request, deps } = input
  const allMappings = ledger.listMappings(batch.id)
  const mappings = allMappings.filter((mapping) => mapping.status === 'created')
  const unique = new Map<string, { mapping: (typeof mappings)[number]; sourceKeys: Set<string> }>()
  for (const mapping of mappings) {
    const key = `${mapping.targetKind}:${mapping.targetId}`
    const current = unique.get(key) ?? { mapping, sourceKeys: new Set<string>() }
    current.sourceKeys.add(mapping.sourceKey)
    unique.set(key, current)
  }
  const hasPersonalAssetMappings = allMappings.some((mapping) => mapping.targetKind === 'personal_asset')
  const holdsBefore = deps.platform.batchHoldCount(batch.id)
  let removed = 0
  let retained = 0
  let releasedPersonalHolds = 0
  const rollbackTargets: MigrationRollbackTarget[] = []
  for (const { mapping, sourceKeys } of unique.values()) {
    const sourceKeyList = [...sourceKeys].sort()
    const prior = ledger.rollbackResult(batch.id, mapping.targetKind, mapping.targetId)
    if (prior !== null) {
      if (prior.status === 'removed') removed += 1
      else retained += 1
      rollbackTargets.push({
        kind: mapping.targetKind,
        id: mapping.targetId,
        status: prior.status,
        reasonCodes: prior.reasonCodes,
        sourceKeys: sourceKeyList,
      })
      continue
    }
    let status: 'removed' | 'retained' = 'retained'
    let reasonCodes: string[] = ['TARGET_POLICY_RETAINED']
    if (REMOVABLE_TARGET_KINDS.has(mapping.targetKind)) {
      const evidence = ledger.targetEvidence(batch.id, mapping.targetKind, mapping.targetId)
      if (evidence === null) {
        reasonCodes = ['ROLLBACK_EVIDENCE_MISSING']
      } else {
        try {
          const snapshot = await readTargetSnapshot({
            targetKind: mapping.targetKind,
            targetId: mapping.targetId,
            request,
            deps,
          })
          if (snapshot === null) {
            reasonCodes = ['ROLLBACK_TARGET_UNAVAILABLE']
          } else if (snapshot.fingerprint !== evidence.fingerprint) {
            reasonCodes = ['TARGET_MODIFIED_AFTER_MIGRATION']
          } else if (mapping.targetKind === 'personal_asset') {
            if ((snapshot.activeReferences ?? 0) > 0) {
              reasonCodes = ['PERSONAL_ASSET_HAS_ACTIVE_REFERENCES']
            } else if (deps.personalAssets?.removeIfUnchanged === undefined) {
              reasonCodes = ['PERSONAL_ASSET_SYNC_LACKS_CAS']
            } else {
              const result = await deps.personalAssets.removeIfUnchanged({
                scope: {
                  userId: request.scope.userId,
                  workspaceId: request.scope.workspaceId,
                  ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
                  workbench: 'ic',
                },
                entryId: mapping.targetId,
                expectedFingerprint: evidence.fingerprint,
                now: deps.now?.() ?? new Date(),
                receiptId: `mrb_${randomUUID()}`,
              })
              if (!result.removed) {
                reasonCodes = ['PERSONAL_ASSET_DELETE_NOT_CONFIRMED']
              } else {
                if (snapshot.assetVersionId !== null && snapshot.assetVersionId !== undefined) {
                  await deps.platform.releaseHold(
                    {
                      ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
                      actorId: request.scope.userId,
                    },
                    snapshot.assetVersionId,
                    personalAssetHolderId(mapping.targetId),
                  )
                  releasedPersonalHolds += 1
                }
                status = 'removed'
                reasonCodes = ['ROLLBACK_EVIDENCE_MATCHED']
              }
            }
          } else if (snapshot.version === null && mapping.targetKind !== 'jm_library') {
            reasonCodes = ['ROLLBACK_VERSION_MISSING']
          } else if (mapping.targetKind === 'canvas_project' && deps.canvas !== undefined) {
            await deps.canvas.softDelete({
              scope: {
                workspaceId: request.scope.workspaceId,
                ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
                workbench: 'ic',
              },
              projectId: mapping.targetId,
              expectedVersion: snapshot.version!,
            })
            status = 'removed'
            reasonCodes = ['ROLLBACK_EVIDENCE_MATCHED']
          } else if (mapping.targetKind === 'prompt' && deps.prompts !== undefined) {
            await deps.prompts.deletePrompt({
              scope: {
                workspaceId: request.scope.workspaceId,
                ownerNamespace: ownerNamespaceFor(request.scope, 'ic'),
                workbench: 'ic',
                canManage: true,
              },
              promptId: mapping.targetId,
              expectedVersion: snapshot.version!,
            })
            status = 'removed'
            reasonCodes = ['ROLLBACK_EVIDENCE_MATCHED']
          } else if (mapping.targetKind === 'jm_library' && deps.jm !== undefined) {
            await deps.jm.deleteLibrary(
              mapping.targetId,
              {
                workspaceId: request.scope.workspaceId,
                ownerNamespace: ownerNamespaceFor(request.scope, 'jm'),
                workbench: 'jm',
              },
              request.scope.userId,
              new Date(),
            )
            status = 'removed'
            reasonCodes = ['ROLLBACK_EVIDENCE_MATCHED']
          } else {
            reasonCodes = ['ROLLBACK_STORE_UNAVAILABLE']
          }
        } catch {
          reasonCodes = ['ROLLBACK_DELETE_FAILED']
        }
      }
    } else {
      reasonCodes = [...(RETAINED_TARGET_REASONS[mapping.targetKind] ?? ['TARGET_POLICY_RETAINED'])]
    }
    ledger.recordRollbackResult({
      batchId: batch.id,
      targetKind: mapping.targetKind,
      targetId: mapping.targetId,
      status,
      reasonCodes,
    })
    if (status === 'removed') removed += 1
    else retained += 1
    rollbackTargets.push({
      kind: mapping.targetKind,
      id: mapping.targetId,
      status,
      reasonCodes,
      sourceKeys: sourceKeyList,
    })
  }
  const releasedBatchHolds =
    retained === 0 && !hasPersonalAssetMappings ? deps.platform.releaseBatchHolds(batch.id) : 0
  const released = releasedBatchHolds + releasedPersonalHolds
  const holdsAfter = deps.platform.batchHoldCount(batch.id)
  const expectedHoldsAfter =
    retained === 0
      ? hasPersonalAssetMappings
        ? Math.max(0, holdsBefore - releasedPersonalHolds)
        : 0
      : holdsBefore
  ledger.setBatchStatus(batch.id, 'rolled_back')
  ledger.audit({
    batchId: batch.id,
    event: 'batch_rolled_back',
    sourceKey: null,
    detail: { removed, retained, released, holdsBefore, holdsAfter },
  })
  return {
    rollback: {
      removed,
      retained,
      releasedObjects: released,
      retainedHolds: holdsAfter,
      targets: rollbackTargets,
    },
    checks: [
      {
        id: 'rollback_targets_removed',
        status: removed + retained === unique.size ? 'passed' : 'failed',
        expected: unique.size,
        actual: removed,
        detail: `removed ${removed}; retained ${retained} with explicit reasons`,
      },
      {
        id: 'rollback_holds_preserved',
        status: holdsAfter === expectedHoldsAfter ? 'passed' : 'failed',
        expected: expectedHoldsAfter,
        actual: holdsAfter,
        detail:
          retained === 0
            ? hasPersonalAssetMappings
              ? 'personal asset holds released only for deleted entries'
              : 'no retained targets; batch holds released'
            : 'batch holds kept because retained targets exist',
      },
      {
        id: 'rollback_objects_released',
        status:
          retained === 0
            ? released === (hasPersonalAssetMappings ? releasedPersonalHolds : holdsBefore)
              ? 'passed'
              : 'failed'
            : 'skipped',
        expected: retained === 0 ? (hasPersonalAssetMappings ? releasedPersonalHolds : holdsBefore) : 0,
        actual: released,
        detail:
          retained === 0
            ? hasPersonalAssetMappings
              ? 'only holds attached to successfully deleted personal entries released'
              : 'batch-scoped local object holds released'
            : 'skipped: retained targets keep their batch holds',
      },
      {
        id: 'rollback_targets_retained',
        status: retained === 0 ? 'skipped' : 'passed',
        expected: null,
        actual: retained,
        detail: 'retained targets and reasons recorded explicitly',
      },
    ],
  }
}

export async function runOriginalMigration(
  command: MigrationCommand,
  request: MigrationRequest,
  deps: MigrationDeps,
  options: MigrationRunOptions = {},
): Promise<MigrationReport> {
  await assertMigrationPathsIsolated({
    sources: request.sources,
    ledgerFile: request.paths.ledgerFile,
    artifactsDir: request.paths.artifactsDir,
    objectStoreDir: request.paths.objectStoreDir,
  })
  if (command !== 'plan' && command !== 'report') {
    await validateMigrationProjectMappings({
      access: deps.access,
      scope: request.scope,
      mappings: request.projectMappings,
    })
  }
  const catalog = await catalogSources(request.sources)
  const ledger = new MigrationLedger(request.paths.ledgerFile)
  const artifacts = new ArtifactStore(request.paths.artifactsDir)
  deps.platform.beginBatch(request.batchId ?? batchIdFor(request, catalog.sourceDigest))
  try {
    const batch = ensureBatch({
      ledger,
      request,
      sourceDigest: catalog.sourceDigest,
      files: catalog.files,
      replacePlan:
        command === 'plan' &&
        ledger.getBatch(batchIdFor(request, catalog.sourceDigest))?.status === 'planned',
    })
    if (command === 'plan') ledger.saveUnits(batch.id, catalog.units.map(plannedUnitReport))
    if (command === 'plan' || command === 'report') {
      return await buildReport({ ledger, artifacts, batch, command, request, deps })
    }
    if (command === 'apply') {
      ledger.setBatchStatus(batch.id, 'applying')
      ledger.audit({
        batchId: batch.id,
        event: 'batch_apply_started',
        sourceKey: null,
        detail: { files: catalog.files.length, units: catalog.units.length },
      })
      const applied = await applyBatch({
        ledger,
        artifacts,
        batch,
        catalog,
        request,
        deps,
        options,
      })
      const units = applied.units
      const failed = units.some((unit) => unit.status === 'rejected')
      ledger.setBatchStatus(batch.id, failed ? 'partial' : 'applied')
      ledger.audit({
        batchId: batch.id,
        event: 'batch_apply_finished',
        sourceKey: null,
        detail: { units: units.length, failed },
      })
      return await buildReport({
        ledger,
        artifacts,
        batch: ledger.getBatch(batch.id)!,
        command,
        request,
        deps,
        thisRun: applied.run,
      })
    }
    if (command === 'verify') {
      const base = await buildReport({ ledger, artifacts, batch, command, request, deps })
      const report = await verifyJmHistoryCosts(artifacts, request.scope, base)
      const failed = report.checks.some((check) => check.status === 'failed') || report.failures.length > 0
      if (batch.status !== 'rolled_back') ledger.setBatchStatus(batch.id, failed ? 'partial' : 'verified')
      return report
    }
    const { checks, rollback } = await rollbackBatch({ ledger, batch, request, deps })
    const rolled = ledger.getBatch(batch.id)!
    return await buildReport({
      ledger,
      artifacts,
      batch: rolled,
      command: 'rollback',
      request,
      deps,
      extraChecks: checks,
      rollback,
    })
  } finally {
    deps.platform.endBatch()
    ledger.close()
  }
}
