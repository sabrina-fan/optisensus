import type { MigrationDeps } from './adapter-types.ts'
import type { ArtifactStore } from './artifact-store.ts'
import { emptyRunSummary } from './engine-batch.ts'
import {
  failuresOf,
  fileReportsOf,
  referencedArtifacts,
  retainedOriginalsOf,
  summaryOf,
  verifyArtifacts,
} from './engine-results.ts'
import { targetChecks } from './engine-target-checks.ts'
import { REMOVABLE_TARGET_KINDS } from './engine-target-read.ts'
import type { MigrationLedger } from './ledger.ts'
import {
  ORIGINAL_MIGRATION_SCHEMA,
  type BatchRecord,
  type MigrationCheckReport,
  type MigrationCommand,
  type MigrationMappingReport,
  type MigrationReport,
  type MigrationRequest,
  type MigrationRollbackReport,
  type MigrationRunSummary,
  type MigrationSummary,
  type MigrationUnitReport,
  type StoredItem,
} from './types.ts'

function sourceCheck(items: readonly StoredItem[]): MigrationCheckReport {
  return {
    id: 'source_files',
    status: 'passed',
    expected: items.length,
    actual: items.length,
    detail: 'ledger source files',
  }
}

function artifactCheck(expected: number, actual: number): MigrationCheckReport {
  return {
    id: 'artifact_hashes',
    status: expected === actual ? 'passed' : 'failed',
    expected,
    actual,
    detail: 'private raw/quarantine artifact hashes',
  }
}

function failedCheck(failures: readonly { code: string }[]): MigrationCheckReport {
  return {
    id: 'failed_items',
    status: failures.length === 0 ? 'passed' : 'failed',
    expected: 0,
    actual: failures.length,
    detail: 'failed source items',
  }
}

function holdsCheck(deps: MigrationDeps, batchId: string): MigrationCheckReport {
  const holds = deps.platform.batchHoldCount(batchId)
  return {
    id: 'batch_object_holds',
    status: 'passed',
    expected: null,
    actual: holds,
    detail: 'local object holds owned by batch',
  }
}

function evidenceCheck(
  ledger: MigrationLedger,
  batchId: string,
  mappings: readonly MigrationMappingReport[],
): MigrationCheckReport | null {
  const capable = mappings.filter(
    (mapping) => mapping.status === 'created' && REMOVABLE_TARGET_KINDS.has(mapping.targetKind),
  )
  if (capable.length === 0) return null
  const evidence = new Set(
    ledger.listTargetEvidence(batchId).map((item) => `${item.targetKind}:${item.targetId}`),
  )
  const evidenced = capable.filter((mapping) =>
    evidence.has(`${mapping.targetKind}:${mapping.targetId}`),
  ).length
  return {
    id: 'rollback_evidence',
    status: evidenced === capable.length ? 'passed' : 'failed',
    expected: capable.length,
    actual: evidenced,
    detail: 'creation-time evidence for rollback-capable targets',
  }
}

async function checkTargets(
  input: ReportInput,
  mappings: readonly MigrationMappingReport[],
  units: readonly MigrationUnitReport[],
): Promise<MigrationCheckReport[]> {
  const { batch, ledger, command, request, deps, artifacts } = input
  const live =
    batch.status === 'rolled_back'
      ? mappings.filter(
          (m) => ledger.rollbackResult(batch.id, m.targetKind, m.targetId)?.status !== 'removed',
        )
      : mappings
  if (command === 'report' || command === 'plan') {
    const unchecked = await targetChecks({
      mappings: live,
      units,
      request,
      deps: { platform: deps.platform },
      artifacts,
    })
    return unchecked.map((c) => ({
      ...c,
      status: 'skipped',
      actual: null,
      detail: 'offline command; use verify to check business targets',
    }))
  }
  return targetChecks({ mappings: live, units, request, deps, artifacts })
}

type ReportInput = {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  command: MigrationCommand
  request: MigrationRequest
  deps: MigrationDeps
  extraChecks?: readonly MigrationCheckReport[]
  rollback?: MigrationRollbackReport
  thisRun?: MigrationRunSummary
}

export async function buildReport(input: ReportInput): Promise<MigrationReport> {
  const { ledger, artifacts, batch, command, deps } = input
  const items = ledger.listItems(batch.id)
  const units = ledger.listUnits(batch.id)
  const mappings = ledger.listMappings(batch.id)
  const artifactRecords = referencedArtifacts(items, ledger.listArtifacts())
  const verifiedArtifacts = await verifyArtifacts(artifacts, artifactRecords)
  const failures = failuresOf(items)
  const checks: MigrationCheckReport[] = [
    sourceCheck(items),
    batch.status === 'planned'
      ? {
          id: 'artifact_hashes',
          status: 'skipped',
          expected: null,
          actual: null,
          detail: 'originals not archived until apply',
        }
      : artifactCheck(
          new Set(items.filter((i) => i.artifactKind !== 'none').map((i) => i.digest)).size,
          verifiedArtifacts,
        ),
    failedCheck(failures),
    holdsCheck(deps, batch.id),
  ]
  const evidence = evidenceCheck(ledger, batch.id, mappings)
  if (evidence !== null) checks.push(evidence)
  checks.push(...(await checkTargets(input, mappings, units)))
  checks.push(...(input.extraChecks ?? []))
  const summary: MigrationSummary = summaryOf(items, units, mappings)
  return {
    schemaVersion: ORIGINAL_MIGRATION_SCHEMA,
    batchId: batch.id,
    command,
    generatedAt: new Date().toISOString(),
    sourceDigest: batch.sourceDigest,
    privacy: { contentIncluded: false, absolutePathsIncluded: false, credentialValuesIncluded: false },
    summary,
    thisRun: input.thisRun ?? emptyRunSummary(),
    units,
    files: fileReportsOf(items),
    mappings,
    failures,
    retainedOriginals: retainedOriginalsOf(items),
    checks,
    ...(input.rollback === undefined ? {} : { rollback: input.rollback }),
  }
}
