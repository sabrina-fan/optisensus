import { mappingReport, type AdapterResult } from './adapter-types.ts'
import { manifestFile } from './adapter-util.ts'
import type { ArtifactStore } from './artifact-store.ts'
import type { CatalogFile, CatalogUnit } from './catalog-types.ts'
import { unitDigest } from './engine-batch.ts'
import type { MigrationLedger } from './ledger.ts'
import type {
  ArtifactRecord,
  MigrationDisposition,
  MigrationFileReport,
  MigrationMappingReport,
  MigrationSummary,
  MigrationUnitReport,
  StoredItem,
} from './types.ts'

export function unitReport(input: {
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

function terminalFileOutcome(file: CatalogFile): AdapterResult['fileOutcomes'][number] | null {
  if (file.credentialBearing) {
    return {
      sourceKey: file.sourceKey,
      disposition: 'credential_excluded',
      reasonCodes: ['CREDENTIAL_BEARING_EXCLUDED', 'ORIGINAL_QUARANTINED'],
    }
  }
  if (file.rejectedCode !== null) {
    return {
      sourceKey: file.sourceKey,
      disposition: 'rejected',
      reasonCodes: [file.rejectedCode, 'ORIGINAL_PRESERVED'],
    }
  }
  return null
}

function duplicateOutcome(
  file: CatalogFile,
  original: AdapterResult['fileOutcomes'][number] | undefined,
): AdapterResult['fileOutcomes'][number] {
  return {
    sourceKey: file.sourceKey,
    disposition: 'duplicate',
    reasonCodes: [...(original?.reasonCodes ?? []), 'DUPLICATE_TARGET_BYTES'],
    ...(original?.targetKind === undefined ? {} : { targetKind: original.targetKind }),
    ...(original?.targetId === undefined ? {} : { targetId: original.targetId }),
  }
}

function fallbackOutcome(
  file: CatalogFile,
  error: string | undefined,
): AdapterResult['fileOutcomes'][number] {
  return {
    sourceKey: file.sourceKey,
    disposition: error === undefined ? 'raw_preserved' : 'rejected',
    reasonCodes: error === undefined ? ['ORIGINAL_PRESERVED'] : [error, 'ORIGINAL_PRESERVED'],
  }
}

function fileOutcome(input: {
  file: CatalogFile
  original: AdapterResult['fileOutcomes'][number] | undefined
  duplicate: boolean
  error: string | undefined
}): AdapterResult['fileOutcomes'][number] {
  const { file, original, duplicate, error } = input
  const terminal = terminalFileOutcome(file)
  if (terminal !== null) return terminal
  if (duplicate) return duplicateOutcome(file, original)
  return original ?? fallbackOutcome(file, error)
}

export function resultForFiles(input: {
  unit: CatalogUnit
  result: AdapterResult
  duplicateKeys: ReadonlySet<string>
  failures: ReadonlyMap<string, string>
}): AdapterResult {
  const { unit, result, duplicateKeys, failures } = input
  const outcomeByKey = new Map(result.fileOutcomes.map((outcome) => [outcome.sourceKey, outcome]))
  return {
    ...result,
    fileOutcomes: unit.files.map((file) =>
      fileOutcome({
        file,
        original: outcomeByKey.get(file.sourceKey),
        duplicate: duplicateKeys.has(file.sourceKey),
        error: failures.get(file.sourceKey),
      }),
    ),
  }
}

export function duplicateFileKeys(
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

export function persistAdapterResult(input: {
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
      sourceKind: unit.kind,
      sourceDigest: source.digest,
      mapping,
    })
    ledger.recordMapping({ batchId, mapping: report })
  }
}

export function summaryOf(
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

export async function verifyArtifacts(
  artifacts: ArtifactStore,
  records: readonly ArtifactRecord[],
): Promise<number> {
  let verified = 0
  for (const record of records) if (await artifacts.verify(record)) verified += 1
  return verified
}

export function referencedArtifacts(
  items: readonly StoredItem[],
  all: readonly ArtifactRecord[],
): ArtifactRecord[] {
  const digests = new Set(items.filter((item) => item.artifactKind !== 'none').map((item) => item.digest))
  return all.filter((artifact) => digests.has(artifact.digest))
}

export function failuresOf(items: readonly StoredItem[]): { sourceKey: string; code: string }[] {
  return [
    ...new Set(
      items.flatMap((item) => {
        const error = item.errorCode ?? (item.disposition === 'rejected' ? 'MIGRATION_ITEM_REJECTED' : null)
        return error === null ? [] : [item.sourceKey + '\u0000' + error]
      }),
    ),
  ].map((value) => {
    const [sourceKey = '', code = 'MIGRATION_ITEM_FAILED'] = value.split('\u0000')
    return { sourceKey, code }
  })
}

export function fileReportsOf(items: readonly StoredItem[]): MigrationFileReport[] {
  return items.map((item) => ({
    sourceKey: item.sourceKey,
    kind: item.kind,
    digest: item.digest,
    bytes: item.bytes,
    extension: item.extension,
    disposition: item.disposition,
    reasonCodes: item.reasonCodes,
    artifactKind: item.artifactKind,
  }))
}

export function retainedOriginalsOf(items: readonly StoredItem[]) {
  return items
    .filter(
      (item) => item.artifactKind !== 'none' && (item.disposition !== 'mapped' || item.errorCode !== null),
    )
    .map((item) => ({
      sourceKey: item.sourceKey,
      digest: item.digest,
      kind: item.kind,
      reasonCodes: item.reasonCodes,
    }))
}
