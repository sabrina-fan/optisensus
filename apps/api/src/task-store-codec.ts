import type { deriveWrite } from './task-store-derive-input.js'
import { randomUUID } from 'node:crypto'
import type { TaskRequest } from './task-policy.ts'
import type { EventRecord, OutboxRecord, TaskLeaseFence, TaskRecord, TaskScope } from './task-records.ts'

export type Row = Record<string, unknown>

export type TaskCreateInput = {
  readonly taskId: string
  readonly scope: TaskScope
  readonly userId: string
  readonly intentKey: string
  readonly request: TaskRequest
  readonly digest: string
  readonly traceId: string
  readonly now: Date
}

export type TaskWriteInput = TaskCreateInput | ReturnType<typeof deriveWrite>

function dateOf(value: unknown): Date {
  if (value instanceof Date) return value
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  throw new Error('任务记录缺少有效时间')
}

function dateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null
  return dateOf(value)
}

function numOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.trim().length > 0) return Number(value)
  throw new Error('任务记录缺少有效数字')
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function jsonOf(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return value
    }
  }
  return value
}

function outputJsonOf(value: unknown): unknown {
  return value === undefined ? null : jsonOf(value)
}

function boolOf(value: unknown): boolean {
  return value === true
}

export function toTask(row: Row): TaskRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    projectId: String(row.projectId),
    workbench: String(row.workbench),
    taskKind: String(row.taskKind),
    operation: String(row.operation),
    intentKey: String(row.intentKey),
    createdByUserId: String(row.createdByUserId),
    requestDigest: String(row.requestDigest),
    traceId: typeof row.traceId === 'string' && row.traceId.length > 0 ? row.traceId : 'trace-unavailable',
    requestJson: jsonOf(row.requestJson),
    status: String(row.status),
    approvalStatus: String(row.approvalStatus),
    requiresApproval: boolOf(row.requiresApproval),
    cancelRequested: boolOf(row.cancelRequested),
    cancelState: strOrNull(row.cancelState),
    progress: numOf(row.progress),
    submissionUnknown: boolOf(row.submissionUnknown),
    executionId: strOrNull(row.executionId),
    executionStatus: strOrNull(row.executionStatus),
    usageId: strOrNull(row.usageId),
    outputJson: outputJsonOf(row.outputJson),
    errorJson: outputJsonOf(row.errorJson),
    retryPolicy: jsonOf(row.retryPolicy),
    localAttempts: numOf(row.localAttempts),
    lastPlatformSeq: numOf(row.lastPlatformSeq),
    authorizationState: String(row.authorizationState),
    authorizationExpiresAt: dateOf(row.authorizationExpiresAt),
    sourceAssetId: strOrNull(row.sourceAssetId),
    sourceVersionId: String(row.sourceVersionId),
    sourceSha256: String(row.sourceSha256),
    sourceByteSize: numOf(row.sourceByteSize),
    sourceObjectVersion: String(row.sourceObjectVersion),
    version: numOf(row.version),
    leaseOwner: strOrNull(row.leaseOwner),
    leaseToken: strOrNull(row.leaseToken),
    leaseExpiresAt: dateOrNull(row.leaseExpiresAt),
    executionReboundAt: dateOrNull(row.executionReboundAt),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
    terminalAt: dateOrNull(row.terminalAt),
  }
}

export function toOutbox(row: Row): OutboxRecord {
  return {
    id: String(row.id),
    taskId: String(row.taskId),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    operation: String(row.operation),
    status: String(row.status),
    attempts: numOf(row.attempts),
    maxAttempts: numOf(row.maxAttempts),
    nextAttemptAt: dateOrNull(row.nextAttemptAt),
    lastErrorCode: strOrNull(row.lastErrorCode),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
    completedAt: dateOrNull(row.completedAt),
  }
}

export function toEvent(row: Row): EventRecord {
  return {
    id: String(row.id),
    taskId: String(row.taskId),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    seq: numOf(row.seq),
    type: String(row.type),
    payload: jsonOf(row.payload),
    createdAt: dateOf(row.createdAt),
  }
}

export function taskScopeWhere(scope: TaskScope): Row {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    projectId: scope.projectId,
    workbench: scope.workbench,
  }
}

export function taskLeaseFenceWhere(fence: TaskLeaseFence | undefined): Row {
  if (fence === undefined) return {}
  return {
    ...fence.extraWhere,
    leaseOwner: fence.owner,
    leaseToken: fence.token,
    leaseExpiresAt: { gt: new Date() },
  }
}

export function taskCreateData(input: TaskWriteInput): Row {
  const request = input.request
  const status = request.requiresApproval ? 'awaiting_approval' : 'ready'
  const approvalStatus = request.requiresApproval ? 'pending' : 'not_required'
  return {
    id: input.taskId,
    ...taskScopeWhere(input.scope),
    taskKind: request.taskKind,
    operation: request.operation,
    intentKey: input.intentKey,
    createdByUserId: input.userId,
    requestDigest: input.digest,
    requestJson: request.operation === 'canvas.derive' ? request.requestJson : request,
    traceId: input.traceId,
    status,
    approvalStatus,
    requiresApproval: request.requiresApproval,
    cancelRequested: false,
    cancelState: null,
    progress: 0,
    submissionUnknown: false,
    executionId: null,
    executionStatus: null,
    usageId: null,
    outputJson: null,
    errorJson: null,
    retryPolicy: request.retryPolicy,
    localAttempts: 0,
    lastPlatformSeq: 0,
    authorizationState: request.operation === 'canvas.derive' ? 'expired' : 'active',
    authorizationExpiresAt: new Date(request.source.authorizationExpiresAt),
    sourceAssetId: request.source.assetId ?? null,
    sourceVersionId: request.source.versionId,
    sourceSha256: request.source.sha256,
    sourceByteSize: BigInt(request.source.byteSize),
    sourceObjectVersion: request.source.objectVersion,
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
    terminalAt: null,
  }
}

export function intentCreateData(input: TaskWriteInput): Row {
  return {
    id: `tint_${randomUUID()}`,
    taskId: input.taskId,
    workspaceId: input.scope.workspaceId,
    ownerNamespace: input.scope.ownerNamespace,
    projectId: input.scope.projectId,
    workbench: input.scope.workbench,
    operation: input.request.operation,
    intentKey: input.intentKey,
    requestDigest: input.digest,
    createdAt: input.now,
  }
}

export function uniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const record = error as { code?: unknown; cause?: unknown }
  if (record.code === 'P2002') return true
  return record.cause !== undefined && uniqueViolation(record.cause)
}
