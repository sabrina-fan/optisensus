import type { CatalogUnit } from './catalog-types.ts'
import { verifyIcWorkflowHistory } from './ic-workflow-history.ts'
import { verifyJmHistoryCosts } from './jm-history-cost.ts'
import type { MigrationDeps } from './adapter-types.ts'
import { ArtifactStore } from './artifact-store.ts'
import { catalogSources } from './catalog.ts'
import { applyBatch } from './engine-apply.ts'
import { batchIdFor, ensureBatch, plannedUnitReport, unitDigest } from './engine-batch.ts'
import { buildReport } from './engine-report.ts'
import { rollbackBatch } from './engine-rollback.ts'
import type { MigrationRunOptions } from './engine-types.ts'
import { assertMigrationPathsIsolated, validateMigrationProjectMappings } from './guardrails.ts'
import { MigrationLedger } from './ledger.ts'
import type {
  BatchRecord,
  MigrationCommand,
  MigrationRequest,
  MigrationReport,
  MigrationProjectMapping,
} from './types.ts'

export type { MigrationRunOptions } from './engine-types.ts'

async function applyCommand(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  catalog: Awaited<ReturnType<typeof catalogSources>>
  request: MigrationRequest
  deps: MigrationDeps
  options: MigrationRunOptions
}): Promise<MigrationReport> {
  const { ledger, artifacts, batch, catalog, request, deps, options } = input
  ledger.setBatchStatus(batch.id, 'applying')
  ledger.audit({
    batchId: batch.id,
    event: 'batch_apply_started',
    sourceKey: null,
    detail: { files: catalog.files.length, units: catalog.units.length },
  })
  const applied = await applyBatch({ ledger, artifacts, batch, catalog, request, deps, options })
  const failed = applied.units.some((unit) => unit.status === 'rejected')
  ledger.setBatchStatus(batch.id, failed ? 'partial' : 'applied')
  ledger.audit({
    batchId: batch.id,
    event: 'batch_apply_finished',
    sourceKey: null,
    detail: { units: applied.units.length, failed },
  })
  return buildReport({
    ledger,
    artifacts,
    batch: ledger.getBatch(batch.id)!,
    command: 'apply',
    request,
    deps,
    thisRun: applied.run,
  })
}

async function verifyCommand(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<MigrationReport> {
  const { ledger, artifacts, batch, request, deps } = input
  const base = await buildReport({ ledger, artifacts, batch, command: 'verify', request, deps })
  const costs = await verifyJmHistoryCosts(artifacts, request.scope, base)
  const report = await verifyIcWorkflowHistory(artifacts, request.scope, costs)
  const failed = report.checks.some((check) => check.status === 'failed') || report.failures.length > 0
  if (batch.status !== 'rolled_back') ledger.setBatchStatus(batch.id, failed ? 'partial' : 'verified')
  return report
}

async function rollbackCommand(input: {
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
  request: MigrationRequest
  deps: MigrationDeps
}): Promise<MigrationReport> {
  const { ledger, artifacts, batch, request, deps } = input
  const { checks, rollback } = await rollbackBatch({ ledger, batchId: batch.id, request, deps })
  return buildReport({
    ledger,
    artifacts,
    batch: ledger.getBatch(batch.id)!,
    command: 'rollback',
    request,
    deps,
    extraChecks: checks,
    rollback,
  })
}

async function runCatalogCommand(input: {
  command: MigrationCommand
  request: MigrationRequest
  deps: MigrationDeps
  options: MigrationRunOptions
  catalog: Awaited<ReturnType<typeof catalogSources>>
  ledger: MigrationLedger
  artifacts: ArtifactStore
  batch: BatchRecord
}): Promise<MigrationReport> {
  const { command, request, deps, options, catalog, ledger, artifacts, batch } = input
  if (command === 'plan') {
    if (batch.status === 'planned') ledger.saveUnits(batch.id, catalog.units.map(plannedUnitReport))
    return buildReport({ ledger, artifacts, batch, command, request, deps })
  }
  if (command === 'report') return buildReport({ ledger, artifacts, batch, command, request, deps })
  if (command === 'apply') {
    return applyCommand({ ledger, artifacts, batch, catalog, request, deps, options })
  }
  if (command === 'verify') return verifyCommand({ ledger, artifacts, batch, request, deps })
  return rollbackCommand({ ledger, artifacts, batch, request, deps })
}

function requirePlannedUnit(unit: CatalogUnit | undefined, mapping: MigrationProjectMapping) {
  const workbench = unit?.workbench
  const target =
    workbench === 'script-video' || workbench === 'remake' || workbench === 'popost' ? 'ic' : workbench
  if (
    !unit ||
    target !== mapping.workbench ||
    unit.kind !== mapping.sourceKind ||
    unitDigest(unit) !== mapping.sourceDigest
  )
    throw new Error('MIGRATION_PROJECT_SOURCE_MISMATCH')
  return unit
}

function validateSources(request: MigrationRequest, catalog: Awaited<ReturnType<typeof catalogSources>>) {
  const units = new Map(catalog.units.map((unit) => [unit.id, unit]))
  const mapped = new Set<string>()
  const cyDestinations = new Set<string>()
  for (const mapping of request.projectMappings ?? []) {
    if (mapping.sourceDigest === undefined) continue
    const unit = requirePlannedUnit(units.get(mapping.sourceProjectId), mapping)
    if (mapped.has(unit.id)) throw new Error('MIGRATION_PROJECT_MAPPING_CONFLICT')
    mapped.add(unit.id)
    if (mapping.workbench !== 'cy') continue
    if (cyDestinations.has(mapping.projectId)) throw new Error('MIGRATION_PROJECT_TARGET_CONFLICT')
    cyDestinations.add(mapping.projectId)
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
  validateSources(request, catalog)
  const ledger = new MigrationLedger(request.paths.ledgerFile)
  const artifacts = new ArtifactStore(request.paths.artifactsDir)
  deps.platform.beginBatch(request.batchId ?? batchIdFor(request, catalog.sourceDigest))
  try {
    const batch = ensureBatch({
      ledger,
      request,
      sourceDigest: catalog.sourceDigest,
      files: catalog.files,
      command,
    })
    return await runCatalogCommand({ command, request, deps, options, catalog, ledger, artifacts, batch })
  } finally {
    deps.platform.endBatch()
    ledger.close()
  }
}
