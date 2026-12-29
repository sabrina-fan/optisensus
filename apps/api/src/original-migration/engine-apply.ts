import { randomUUID } from 'node:crypto'
import type { AdapterContext, AdapterResult, MigrationDeps } from './adapter-types.ts'
import { preservedResult, rejectedResult, safeErrorCode } from './adapter-util.ts'
import type { ArtifactStore } from './artifact-store.ts'
import { readVerifiedSourceFile } from './catalog.ts'
import type { CatalogFile, CatalogResult, CatalogUnit } from './catalog-types.ts'
import {
  UNIT_PRIORITY,
  accumulateRunResult,
  adapterOf,
  runAccumulator,
  runSummaryOf,
  type RunAccumulator,
} from './engine-batch.ts'
import type { MigrationRunOptions } from './engine-types.ts'
import { duplicateFileKeys, persistAdapterResult, resultForFiles, unitReport } from './engine-results.ts'
import { recordRollbackEvidence } from './engine-target-read.ts'
import type { MigrationLedger } from './ledger.ts'
import type {
  ArtifactRecord,
  BatchRecord,
  MigrationDisposition,
  MigrationRequest,
  MigrationRunSummary,
  MigrationUnitReport,
} from './types.ts'

function safeUnitFiles(unit: CatalogUnit): CatalogFile[] {
  return unit.files.filter((file) => !file.credentialBearing && file.rejectedCode === null)
}

function noSafeFileResult(unit: CatalogUnit): AdapterResult {
  const rejectedCodes = [
    ...new Set(unit.files.flatMap((file) => (file.rejectedCode === null ? [] : [file.rejectedCode]))),
  ]
  if (rejectedCodes.length > 0) {
    return rejectedResult({ unit, reasonCodes: [...rejectedCodes, 'ORIGINAL_PRESERVED'] })
  }
  return preservedResult({
    unit,
    reasonCodes: ['CREDENTIAL_BEARING_EXCLUDED', 'ORIGINAL_QUARANTINED'],
    credentialBearing: true,
  })
}

function adapterUnitOf(unit: CatalogUnit, safeFiles: readonly CatalogFile[]): CatalogUnit {
  if (safeFiles.length === unit.files.length) return unit
  const manifest =
    safeFiles.find((file) => file.sourceKey === unit.manifest?.sourceKey) ?? safeFiles[0] ?? null
  return { ...unit, files: safeFiles, manifest, credentialBearing: false }
}

async function executeAdapter(input: {
  unit: CatalogUnit
  sourceFiles: readonly CatalogFile[]
  batchId: string
  request: MigrationRequest
  deps: MigrationDeps
  artifacts: ArtifactStore
  adapters: MigrationRunOptions['adapters']
}): Promise<AdapterResult> {
  const { unit, sourceFiles, batchId, request, deps, artifacts, adapters } = input
  const safeFiles = safeUnitFiles(unit)
  if (safeFiles.length === 0) return noSafeFileResult(unit)
  const context: AdapterContext = {
    unit: adapterUnitOf(unit, safeFiles),
    sourceFiles,
    batchId,
    scope: request.scope,
    paths: request.paths,
    projectMappings: request.projectMappings ?? [],
    deps,
    artifacts,
    now: deps.now?.() ?? new Date(),
  }
  return adapterOf(unit.kind, adapters)(context)
}

async function executeAdapterSafely(input: Parameters<typeof executeAdapter>[0]): Promise<{
  result: AdapterResult
  errorCode: string | null
}> {
  try {
    return { result: await executeAdapter(input), errorCode: null }
  } catch (error) {
    const code = safeErrorCode(error)
    return {
      result: rejectedResult({ unit: input.unit, reasonCodes: [code, 'ORIGINAL_RETAINED'] }),
      errorCode: code,
    }
  }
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

function unitStatusOf(result: AdapterResult): MigrationDisposition {
  if (result.fileOutcomes.some((outcome) => outcome.disposition === 'mapped')) return 'mapped'
  const duplicate = result.fileOutcomes.some((outcome) => outcome.disposition === 'duplicate')
  const duplicateOnly =
    duplicate &&
    result.fileOutcomes.every(
      (outcome) => outcome.disposition === 'duplicate' || outcome.disposition === 'raw_preserved',
    )
  return duplicateOnly ? 'duplicate' : result.status
}

function leaseBusy(input: {
  unit: CatalogUnit
  ledger: MigrationLedger
  batchId: string
  run: RunAccumulator
}): MigrationUnitReport {
  const { unit, ledger, batchId, run } = input
  const manifest = unit.manifest ?? unit.files[0]!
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

function failedUnit(input: {
  unit: CatalogUnit
  ledger: MigrationLedger
  batchId: string
  run: RunAccumulator
  error: unknown
}): MigrationUnitReport {
  const { unit, ledger, batchId, run, error } = input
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
  const { ledger, artifacts, batchId, unit, sourceFiles, request, deps, adapters, seenTargets } = input
  const lease = ledger.claimLease({ batchId, itemKey: unit.id, owner: input.owner, ttlMs: input.leaseTtlMs })
  if (lease === null) return leaseBusy({ unit, ledger, batchId, run: input.run })
  try {
    ledger.checkpoint({
      batchId,
      itemKey: unit.id,
      stage: 'apply',
      state: 'started',
      detail: { files: unit.files.length },
    })
    for (const file of unit.files) await archiveFile({ file, artifacts, ledger, batchId })
    const outcome = await executeAdapterSafely({
      unit,
      sourceFiles,
      batchId,
      request,
      deps,
      artifacts,
      adapters,
    })
    const duplicateKeys = duplicateFileKeys(unit, outcome.result, seenTargets)
    const result = resultForFiles({ unit, result: outcome.result, duplicateKeys, failures: new Map() })
    persistAdapterResult({ ledger, batchId, unit, result, duplicateKeys, errorCode: outcome.errorCode })
    accumulateRunResult(input.run, result)
    await recordRollbackEvidence({ ledger, batchId, unit, result, request, deps })
    ledger.checkpoint({
      batchId,
      itemKey: unit.id,
      stage: 'apply',
      state: outcome.errorCode === null ? 'completed' : 'failed',
      detail: { errorCode: outcome.errorCode ?? '' },
    })
    return unitReport({ unit, result, status: unitStatusOf(result), files: unit.files })
  } catch (error) {
    return failedUnit({ unit, ledger, batchId, run: input.run, error })
  } finally {
    ledger.releaseLease(batchId, unit.id, lease)
  }
}

export async function applyBatch(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  catalog: CatalogResult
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
