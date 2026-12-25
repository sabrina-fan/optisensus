import { connectGeneratedClient, type ConnectedBusinessClient } from '@optisensus/database'
import { batchView, caseView, metricsOf, recordView } from './mapping.js'
import type {
  EvaluationBatch,
  EvaluationCase,
  EvaluationMetricScope,
  EvaluationMetrics,
  EvaluationRecord,
  EvaluationReviewVerdict,
  EvaluationScope,
  NewEvaluationBatch,
  NewEvaluationCase,
  NewEvaluationRecord,
  Row,
} from './types.js'

export type * from './types.js'

type CreateBatchInput = {
  readonly batch: NewEvaluationBatch
  readonly cases: readonly NewEvaluationCase[]
  readonly now: Date
}

type UpdateReviewInput = {
  readonly scope: EvaluationScope
  readonly batchId: string
  readonly recordId: string
  readonly verdict: EvaluationReviewVerdict
  readonly score: number
  readonly comment: string
  readonly reviewedAt: Date
}

type FinishExportInput = {
  readonly scope: EvaluationScope
  readonly recordId: string
  readonly ok: boolean
  readonly reviewRevision: number
  readonly errorCode: string | null
  readonly now: Date
}

export type EvaluationStore = {
  createBatch(input: CreateBatchInput): Promise<{ batch: EvaluationBatch; cases: EvaluationCase[] }>
  listBatches(scope: EvaluationScope): Promise<EvaluationBatch[]>
  getBatch(scope: EvaluationScope, batchId: string): Promise<EvaluationBatch | null>
  listCases(scope: EvaluationScope, batchId: string): Promise<EvaluationCase[]>
  listRecords(scope: EvaluationScope, batchId: string): Promise<EvaluationRecord[]>
  getRecord(scope: EvaluationScope, batchId: string, recordId: string): Promise<EvaluationRecord | null>
  createRecord(input: NewEvaluationRecord): Promise<EvaluationRecord>
  updateReview(input: UpdateReviewInput): Promise<EvaluationRecord | null>
  finishExport(input: FinishExportInput): Promise<void>
  metrics(scope: EvaluationMetricScope): Promise<EvaluationMetrics>
  disconnect(): Promise<void>
}

function scopeWhere(scope: EvaluationScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    userId: scope.userId,
  }
}

function metricWhere(scope: EvaluationMetricScope): Row {
  return { workspaceId: scope.workspaceId, ownerNamespace: scope.ownerNamespace, workbench: scope.workbench }
}

function batchData(batch: NewEvaluationBatch, now: Date): Row {
  return {
    id: batch.id,
    workspaceId: batch.workspaceId,
    ownerNamespace: batch.ownerNamespace,
    workbench: batch.workbench,
    userId: batch.userId,
    name: batch.name,
    purpose: batch.purpose,
    profileKey: batch.profileKey,
    parameters: batch.parameters,
    allowedTools: batch.allowedTools,
    allowedNodeIds: batch.allowedNodeIds,
    exportApproved: batch.exportApproved,
    caseCount: batch.caseCount,
    createdAt: now,
    updatedAt: now,
  }
}

function caseData(item: NewEvaluationCase, now: Date): Row {
  return {
    id: item.id,
    batchId: item.batchId,
    workspaceId: item.workspaceId,
    ownerNamespace: item.ownerNamespace,
    workbench: item.workbench,
    userId: item.userId,
    caseKey: item.caseKey,
    messages: item.messages,
    criteria: item.criteria,
    ...(item.document === null ? {} : { document: item.document }),
    contentApproved: item.contentApproved,
    createdAt: now,
  }
}

function recordData(record: NewEvaluationRecord, now: Date): Row {
  return {
    id: record.id,
    batchId: record.batchId,
    caseKey: record.caseKey,
    workspaceId: record.workspaceId,
    ownerNamespace: record.ownerNamespace,
    workbench: record.workbench,
    userId: record.userId,
    traceId: record.traceId,
    invocationId: record.invocationId,
    recordStatus: record.recordStatus,
    errorCode: record.errorCode,
    sample: record.sample,
    criteria: record.criteria,
    reply: record.reply,
    toolEvidence: record.toolEvidence,
    versions: record.versions,
    usage: record.usage,
    reviewVerdict: record.reviewVerdict,
    reviewScore: record.reviewScore,
    reviewComment: record.reviewComment,
    reviewedAt: record.reviewedAt === null ? null : new Date(record.reviewedAt),
    reviewRevision: record.reviewRevision,
    exportStatus: record.exportStatus,
    exportAttempts: record.exportAttempts,
    lastExportError: record.lastExportError,
    exportedAt: record.exportedAt === null ? null : new Date(record.exportedAt),
    baseExported: record.baseExported,
    exportedReviewRevision: record.exportedReviewRevision,
    createdAt: now,
    updatedAt: now,
  }
}

function batchWriteStore(client: ConnectedBusinessClient): Pick<EvaluationStore, 'createBatch'> {
  return {
    async createBatch(input) {
      return client.$transaction(async (tx) => {
        const created = await tx.agentEvaluationBatch.create({ data: batchData(input.batch, input.now) })
        if (input.cases.length > 0) {
          await tx.agentEvaluationCase.createMany({
            data: input.cases.map((item) => caseData(item, input.now)),
          })
        }
        const rows = await tx.agentEvaluationCase.findMany({
          where: { batchId: input.batch.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
        return { batch: batchView(created), cases: rows.map(caseView) }
      })
    },
  }
}

function batchReadStore(
  client: ConnectedBusinessClient,
): Pick<EvaluationStore, 'listBatches' | 'getBatch' | 'listCases' | 'listRecords'> {
  return {
    async listBatches(scope) {
      const rows = await client.agentEvaluationBatch.findMany({
        where: scopeWhere(scope),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      return rows.map(batchView)
    },
    async getBatch(scope, batchId) {
      const row = await client.agentEvaluationBatch.findFirst({
        where: { id: batchId, ...scopeWhere(scope) },
      })
      return row ? batchView(row) : null
    },
    async listCases(scope, batchId) {
      const rows = await client.agentEvaluationCase.findMany({
        where: { batchId, ...scopeWhere(scope) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(caseView)
    },
    async listRecords(scope, batchId) {
      const rows = await client.agentEvaluationRecord.findMany({
        where: { batchId, ...scopeWhere(scope) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
      return rows.map(recordView)
    },
  }
}

function recordStore(client: ConnectedBusinessClient): Pick<EvaluationStore, 'getRecord' | 'createRecord'> {
  return {
    async getRecord(scope, batchId, recordId) {
      const row = await client.agentEvaluationRecord.findFirst({
        where: { id: recordId, batchId, ...scopeWhere(scope) },
      })
      return row ? recordView(row) : null
    },
    async createRecord(input) {
      const row = await client.agentEvaluationRecord.create({ data: recordData(input, new Date()) })
      return recordView(row)
    },
  }
}

function reviewStore(client: ConnectedBusinessClient): Pick<EvaluationStore, 'updateReview'> {
  return {
    async updateReview(input) {
      const result = await client.agentEvaluationRecord.updateMany({
        where: { id: input.recordId, batchId: input.batchId, ...scopeWhere(input.scope) },
        data: {
          reviewVerdict: input.verdict,
          reviewScore: input.score,
          reviewComment: input.comment,
          reviewedAt: input.reviewedAt,
          reviewRevision: { increment: 1 },
          exportStatus: 'pending',
          lastExportError: null,
          exportedAt: null,
          updatedAt: input.reviewedAt,
        },
      })
      if (result.count === 0) return null
      const row = await client.agentEvaluationRecord.findFirst({
        where: { id: input.recordId, batchId: input.batchId, ...scopeWhere(input.scope) },
      })
      return row ? recordView(row) : null
    },
  }
}

async function markExported(
  client: ConnectedBusinessClient,
  where: Row,
  input: FinishExportInput,
): Promise<void> {
  await client.agentEvaluationRecord.updateMany({
    where,
    data: {
      exportAttempts: { increment: 1 },
      exportStatus: 'exported',
      lastExportError: null,
      exportedAt: input.now,
      baseExported: true,
      exportedReviewRevision: input.reviewRevision,
      updatedAt: input.now,
    },
  })
}

async function markPending(
  client: ConnectedBusinessClient,
  where: Row,
  input: FinishExportInput,
): Promise<void> {
  await client.agentEvaluationRecord.updateMany({
    where,
    data: {
      exportAttempts: { increment: 1 },
      exportStatus: 'pending',
      lastExportError: input.errorCode === null ? 'EXPORT_FAILED' : input.errorCode.slice(0, 200),
      exportedAt: null,
      updatedAt: input.now,
    },
  })
}

function exportStore(client: ConnectedBusinessClient): Pick<EvaluationStore, 'finishExport'> {
  return {
    async finishExport(input) {
      const where = { id: input.recordId, ...scopeWhere(input.scope) }
      if (input.ok) await markExported(client, where, input)
      else await markPending(client, where, input)
    },
  }
}

function metricsStore(client: ConnectedBusinessClient): Pick<EvaluationStore, 'metrics'> {
  return {
    async metrics(scope) {
      const where = metricWhere(scope)
      const [batches, cases, records, completed, failed, pendingExport, exported, reviewed] =
        await Promise.all([
          client.agentEvaluationBatch.count({ where }),
          client.agentEvaluationCase.count({ where }),
          client.agentEvaluationRecord.count({ where }),
          client.agentEvaluationRecord.count({ where: { ...where, recordStatus: 'completed' } }),
          client.agentEvaluationRecord.count({ where: { ...where, recordStatus: 'failed' } }),
          client.agentEvaluationRecord.count({ where: { ...where, exportStatus: 'pending' } }),
          client.agentEvaluationRecord.count({ where: { ...where, exportStatus: 'exported' } }),
          client.agentEvaluationRecord.count({
            where: { ...where, reviewVerdict: { in: ['approved', 'needs_revision'] } },
          }),
        ])
      return metricsOf({ batches, cases, records, completed, failed, pendingExport, exported, reviewed })
    },
  }
}

function connectStore(client: ConnectedBusinessClient): EvaluationStore {
  return {
    ...batchWriteStore(client),
    ...batchReadStore(client),
    ...recordStore(client),
    ...reviewStore(client),
    ...exportStore(client),
    ...metricsStore(client),
    async disconnect() {
      await client.$disconnect().catch(() => undefined)
    },
  }
}

export async function connectEvaluationStore(url: string): Promise<EvaluationStore> {
  const client = await connectGeneratedClient('business', url)
  return connectStore(client)
}
