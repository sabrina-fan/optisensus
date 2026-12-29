import { verifyJmHistoryCosts } from './jm-history-cost.ts'
import type { MigrationDeps } from './adapter-types.ts'
import { ArtifactStore } from './artifact-store.ts'
import { catalogSources } from './catalog.ts'
import { applyBatch } from './engine-apply.ts'
import { batchIdFor, ensureBatch, plannedUnitReport } from './engine-batch.ts'
import { buildReport } from './engine-report.ts'
import { rollbackBatch } from './engine-rollback.ts'
import type { MigrationRunOptions } from './engine-types.ts'
import { assertMigrationPathsIsolated, validateMigrationProjectMappings } from './guardrails.ts'
import { MigrationLedger } from './ledger.ts'
import type { BatchRecord, MigrationCommand, MigrationRequest, MigrationReport } from './types.ts'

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
  const report = await verifyJmHistoryCosts(artifacts, request.scope, base)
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
    ledger.saveUnits(batch.id, catalog.units.map(plannedUnitReport))
    return buildReport({ ledger, artifacts, batch, command, request, deps })
  }
  if (command === 'report') return buildReport({ ledger, artifacts, batch, command, request, deps })
  if (command === 'apply') {
    return applyCommand({ ledger, artifacts, batch, catalog, request, deps, options })
  }
  if (command === 'verify') return verifyCommand({ ledger, artifacts, batch, request, deps })
  return rollbackCommand({ ledger, artifacts, batch, request, deps })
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
    return await runCatalogCommand({ command, request, deps, options, catalog, ledger, artifacts, batch })
  } finally {
    deps.platform.endBatch()
    ledger.close()
  }
}
