import type { AdapterFileOutcome, AdapterResult } from './adapter-types.ts'
import type { CatalogFile, CatalogUnit } from './catalog-types.ts'
import type { MigrationDisposition, MigrationMetrics, MigrationTarget } from './types.ts'
import { sha256 } from './util.ts'

export function referenceDigest(value: string): string {
  return `ref_${sha256(value).slice(0, 24)}`
}

export function fileOutcomes(
  unit: CatalogUnit,
  disposition: MigrationDisposition,
  reasonCodes: readonly string[],
): AdapterFileOutcome[] {
  return unit.files.map((file) => ({ sourceKey: file.sourceKey, disposition, reasonCodes }))
}

export function preservedResult(input: {
  unit: CatalogUnit
  metrics?: MigrationMetrics
  missingReferenceDigests?: readonly string[]
  unmappedFields?: readonly string[]
  reasonCodes: readonly string[]
  credentialBearing?: boolean
}): AdapterResult {
  const disposition: MigrationDisposition =
    input.credentialBearing === true ? 'credential_excluded' : 'raw_preserved'
  return {
    status: disposition,
    metrics: input.metrics ?? {},
    targets: [],
    mappings: [],
    fileOutcomes: fileOutcomes(input.unit, disposition, input.reasonCodes),
    missingReferenceDigests: input.missingReferenceDigests ?? [],
    unmappedFields: input.unmappedFields ?? [],
    reasonCodes: input.reasonCodes,
    originalPreserved: true,
  }
}

export function rejectedResult(input: {
  unit: CatalogUnit
  metrics?: MigrationMetrics
  reasonCodes: readonly string[]
}): AdapterResult {
  return {
    status: 'rejected',
    metrics: input.metrics ?? {},
    targets: [],
    mappings: [],
    fileOutcomes: fileOutcomes(input.unit, 'rejected', input.reasonCodes),
    missingReferenceDigests: [],
    unmappedFields: [],
    reasonCodes: input.reasonCodes,
    originalPreserved: true,
  }
}

export function target(
  kind: string,
  id: string,
  status: MigrationTarget['status'],
  rollback: MigrationTarget['rollback'],
): MigrationTarget {
  return { kind, id, status, rollback }
}

export function safeErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && /^[A-Z0-9_]{2,64}$/u.test(code)) return code
  }
  if (error instanceof Error && /^[A-Z0-9_]{2,64}$/u.test(error.name)) return error.name
  return 'MIGRATION_ITEM_FAILED'
}

export function metrics(entries: readonly (readonly [string, number])[]): MigrationMetrics {
  return Object.fromEntries(entries.filter(([, value]) => Number.isFinite(value)))
}

export function addMetric(metrics: MigrationMetrics, key: string, amount: number): MigrationMetrics {
  return { ...metrics, [key]: (metrics[key] ?? 0) + amount }
}

export function manifestFile(unit: CatalogUnit): CatalogFile {
  const file = unit.manifest ?? unit.files[0]
  if (file === undefined) throw new Error('MIGRATION_UNIT_EMPTY')
  return file
}
