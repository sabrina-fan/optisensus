import type { EvaluationBatch, EvaluationCase, EvaluationRecord } from '../agent-evaluation-store/index.js'
import { sanitizeJson, sanitizeText } from './sanitize.js'

function safeJson(value: unknown): unknown {
  return sanitizeJson(value)
}

export function publicEvaluationBatch(batch: EvaluationBatch) {
  return {
    id: batch.id,
    name: sanitizeText(batch.name),
    purpose: batch.purpose,
    profileKey: batch.profileKey,
    parameters: safeJson(batch.parameters),
    allowedTools: [...batch.allowedTools],
    allowedNodeIds: [...batch.allowedNodeIds],
    exportApproved: batch.exportApproved,
    caseCount: batch.caseCount,
    createdAt: batch.createdAt,
    updatedAt: batch.updatedAt,
  }
}

export function publicEvaluationCase(item: EvaluationCase) {
  return {
    id: item.id,
    caseKey: item.caseKey,
    contentApproved: item.contentApproved,
    criteria: item.criteria === null ? null : sanitizeText(item.criteria),
    messages: safeJson(item.messages),
    document: item.document === null ? null : safeJson(item.document),
    createdAt: item.createdAt,
  }
}

export function publicEvaluationRecord(record: EvaluationRecord) {
  return {
    recordId: record.id,
    batchId: record.batchId,
    caseKey: record.caseKey,
    invocationId: record.invocationId,
    traceId: record.traceId,
    recordStatus: record.recordStatus,
    errorCode: record.errorCode,
    sample: safeJson(record.sample),
    criteria: record.criteria === null ? null : sanitizeText(record.criteria),
    reply: sanitizeText(record.reply),
    toolEvidence: safeJson(record.toolEvidence),
    versions: record.versions,
    usage: record.usage,
    reviewVerdict: record.reviewVerdict,
    reviewScore: record.reviewScore,
    reviewComment: record.reviewComment === null ? null : sanitizeText(record.reviewComment),
    reviewedAt: record.reviewedAt,
    reviewRevision: record.reviewRevision,
    exportStatus: record.exportStatus,
    exportAttempts: record.exportAttempts,
    lastExportError: record.lastExportError,
    exportedAt: record.exportedAt,
    baseExported: record.baseExported,
    exportedReviewRevision: record.exportedReviewRevision,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}
