import type { EvaluationStore } from '../agent-evaluation-store/index.js'
import type { EvaluationBatch, EvaluationRecord, EvaluationScope } from '../agent-evaluation-store/index.js'
import type { EvaluationExportConfig } from './config.js'
import { LangfuseClient, LangfuseClientError } from './langfuse-client.js'
import {
  baseScores,
  datasetItemPayload,
  otelPayload,
  reviewScores,
  traceSpanIds,
} from './langfuse-payloads.js'
import { logStructured } from '../observability-log.js'

export type ExportAuditEntry = {
  readonly action: 'agent_evaluation.exported' | 'agent_evaluation.export_pending'
  readonly outcome: 'ok' | 'error'
  readonly scope: EvaluationScope
  readonly batchId: string
  readonly recordId: string
  readonly exportStatus: 'pending' | 'exported'
  readonly exportAttempts: number
  readonly errorCode?: string
}

type ExportAudit = (entry: ExportAuditEntry) => Promise<void>

export type ExportBatchSummary = {
  readonly batchId: string
  readonly enabled: boolean
  readonly approved: boolean
  readonly skipped?: string
  readonly attempted: number
  readonly exported: number
  readonly pending: number
}

export type ExportBatchInput = {
  readonly scope: EvaluationScope
  readonly batch: EvaluationBatch
  readonly records: readonly EvaluationRecord[]
  readonly config: EvaluationExportConfig
  readonly store: EvaluationStore
  readonly audit: ExportAudit
}

function errorCodeOf(error: unknown): string {
  if (error instanceof LangfuseClientError) return error.code.slice(0, 200)
  return 'LANGFUSE_EXPORT_FAILED'
}

function pendingCount(records: readonly EvaluationRecord[]): number {
  return records.filter((record) => record.exportStatus === 'pending').length
}

async function exportBase(
  client: LangfuseClient,
  batch: EvaluationBatch,
  record: EvaluationRecord,
  ids: ReturnType<typeof traceSpanIds>,
): Promise<void> {
  await client.ensureDataset(batch.id)
  if (!(await client.hasDatasetItem(record.id))) {
    await client.createDatasetItem(datasetItemPayload(batch, record))
  }
  const required = [ids.rootSpanId, ids.generationSpanId, ...ids.toolSpanIds]
  const existing = await client.observationIds(ids.traceId)
  if (!required.every((id) => existing.includes(id))) {
    await client.postOtel(otelPayload(batch, record, ids))
  }
  for (const score of baseScores(batch, record, ids)) await client.postScore(score)
}

async function exportReview(
  client: LangfuseClient,
  record: EvaluationRecord,
  ids: ReturnType<typeof traceSpanIds>,
): Promise<void> {
  if (record.reviewVerdict === null || record.reviewRevision <= record.exportedReviewRevision) return
  for (const score of reviewScores(record, ids)) await client.postScore(score)
}

async function exportRecord(
  client: LangfuseClient,
  batch: EvaluationBatch,
  record: EvaluationRecord,
): Promise<void> {
  const ids = traceSpanIds(record)
  if (!record.baseExported) await exportBase(client, batch, record, ids)
  await exportReview(client, record, ids)
}

async function auditSuccess(input: ExportBatchInput, record: EvaluationRecord): Promise<void> {
  await input.audit({
    action: 'agent_evaluation.exported',
    outcome: 'ok',
    scope: input.scope,
    batchId: input.batch.id,
    recordId: record.id,
    exportStatus: 'exported',
    exportAttempts: record.exportAttempts + 1,
  })
}

async function auditFailure(
  input: ExportBatchInput,
  record: EvaluationRecord,
  errorCode: string,
): Promise<void> {
  const nextAttempts = record.exportAttempts + 1
  logStructured('warn', 'agent_evaluation.export_pending', {
    batchId: input.batch.id,
    recordId: record.id,
    exportStatus: 'pending',
    exportAttempts: nextAttempts,
    errorCode,
  })
  await input.audit({
    action: 'agent_evaluation.export_pending',
    outcome: 'error',
    scope: input.scope,
    batchId: input.batch.id,
    recordId: record.id,
    exportStatus: 'pending',
    exportAttempts: nextAttempts,
    errorCode,
  })
}

async function exportOne(
  input: ExportBatchInput,
  client: LangfuseClient,
  record: EvaluationRecord,
): Promise<boolean> {
  try {
    await exportRecord(client, input.batch, record)
    await auditSuccess(input, record)
    await input.store.finishExport({
      scope: input.scope,
      recordId: record.id,
      ok: true,
      reviewRevision: record.reviewRevision,
      errorCode: null,
      now: new Date(),
    })
    return true
  } catch (error) {
    const errorCode = errorCodeOf(error)
    await auditFailure(input, record, errorCode)
    await input.store.finishExport({
      scope: input.scope,
      recordId: record.id,
      ok: false,
      reviewRevision: record.reviewRevision,
      errorCode,
      now: new Date(),
    })
    return false
  }
}

async function remainingPending(input: ExportBatchInput): Promise<number> {
  const rows = await input.store.listRecords(input.scope, input.batch.id)
  return pendingCount(rows)
}

export async function exportEvaluationBatch(input: ExportBatchInput): Promise<ExportBatchSummary> {
  const beforePending = pendingCount(input.records)
  if (!input.batch.exportApproved) {
    return {
      batchId: input.batch.id,
      enabled: true,
      approved: false,
      skipped: 'EXPORT_NOT_APPROVED',
      attempted: 0,
      exported: 0,
      pending: beforePending,
    }
  }
  if (!input.config.enabled) {
    return {
      batchId: input.batch.id,
      enabled: false,
      approved: true,
      skipped: 'EXPORT_DISABLED',
      attempted: 0,
      exported: 0,
      pending: beforePending,
    }
  }
  const pending = input.records.filter((record) => record.exportStatus === 'pending')
  if (pending.length === 0) {
    return {
      batchId: input.batch.id,
      enabled: true,
      approved: true,
      attempted: 0,
      exported: 0,
      pending: 0,
    }
  }
  const client = new LangfuseClient(input.config)
  let exported = 0
  for (const record of pending) {
    if (await exportOne(input, client, record)) exported += 1
  }
  return {
    batchId: input.batch.id,
    enabled: true,
    approved: true,
    attempted: pending.length,
    exported,
    pending: await remainingPending(input),
  }
}
