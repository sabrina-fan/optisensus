import { emptyGenerationState, activeGenerationRecord } from './generation-types.ts'
import type {
  JmGenerationArtifact,
  JmGenerationAttemptStatus,
  JmGenerationContinuity,
  JmGenerationMode,
  JmGenerationRecord,
  JmGenerationReferenceRecord,
  JmGenerationState,
} from './generation-types.ts'
import { JmError } from './errors.ts'
import { requireTask, type JmOperationDeps, type JmProjectContext } from './ops-shared.ts'
import { money } from './money.ts'
import { sha256Hex } from './budget-estimate.ts'
import type { JmJsonObject, JmTaskRecord } from './types.ts'

export type JmGenerationAttemptView = {
  attemptId: string
  segmentIndex: number
  mode: JmGenerationMode
  status: JmGenerationAttemptStatus
  resolution: '480p' | '720p' | '1080p'
  aspectRatio: '9:16'
  profileKey: string
  configVersion: number
  modelId: string
  durationSec: number
  prompt: string
  parameters: JmJsonObject
  references: JmGenerationReferenceRecord[]
  continuity: JmGenerationContinuity | null
  invocationId: string | null
  providerRequestId: string | null
  idempotencyKey: string
  reservedAmount: number | null
  errorCode: string | null
  errorMessage: string | null
  stopRequested: boolean
  versionId: string | null
  versionNumber: number | null
  artifact: JmGenerationArtifact | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}

export type JmGenerationView = {
  taskId: string
  taskVersion: number
  stopped: boolean
  stoppedAt: string | null
  stopReason: string | null
  activeJimeng?: true
  activeAttemptId: string | null
  attempts: JmGenerationAttemptView[]
}

export type GenerationSubmitResult = {
  replayed: boolean
  generation: JmGenerationView
  attempt: JmGenerationAttemptView
}

export function stateOf(task: JmTaskRecord): JmGenerationState {
  return task.generationState ?? emptyGenerationState()
}

// expectedVersion 只保护首次提交。重放时任务可能已因回片、结算或换参考而更新。
export function requestDigest(
  taskId: string,
  segmentIndex: number,
  mode: JmGenerationMode,
  previewSignature?: string | null,
): string {
  const order = { taskId, segmentIndex, mode }
  // 老记录没有区分普通替换与预览重制。新替换显式保存 null 对应的摘要。
  return sha256Hex(previewSignature === undefined ? order : { ...order, previewSignature })
}

function referenceMeta(reference: JmGenerationReferenceRecord): Partial<JmGenerationReferenceRecord> {
  return {
    ...(reference.segmentIndex === undefined ? {} : { segmentIndex: reference.segmentIndex }),
    ...(reference.referenceId === undefined ? {} : { referenceId: reference.referenceId }),
    ...(reference.referenceRevision === undefined ? {} : { referenceRevision: reference.referenceRevision }),
    ...(reference.extractionId === undefined ? {} : { extractionId: reference.extractionId }),
    ...(reference.holderId === undefined ? {} : { holderId: reference.holderId }),
    ...(reference.sourceVersionId === undefined ? {} : { sourceVersionId: reference.sourceVersionId }),
    ...(reference.cropVersion === undefined ? {} : { cropVersion: reference.cropVersion }),
  }
}

function referenceView(reference: JmGenerationReferenceRecord): JmGenerationReferenceRecord {
  return {
    role: reference.role,
    label: reference.label,
    platformVersionId: reference.platformVersionId,
    digest: reference.digest,
    mediaType: reference.mediaType,
    ...referenceMeta(reference),
  }
}

export function attemptView(record: JmGenerationRecord, task: JmTaskRecord): JmGenerationAttemptView {
  const request = task.budgetRequests.find((r) => r.idempotencyKey === record.budgetRequestKey)
  const reservedAmount = request?.priceSource === 'unknown' ? null : record.reservedAmount
  return {
    attemptId: record.attemptId,
    segmentIndex: record.segmentIndex,
    mode: record.mode,
    status: record.status,
    resolution: record.resolution,
    aspectRatio: record.aspectRatio,
    profileKey: record.profileKey,
    configVersion: record.configVersion,
    modelId: record.modelId,
    durationSec: record.durationSec,
    prompt: record.prompt,
    parameters: { ...record.parameters },
    references: record.references.map(referenceView),
    continuity: record.continuity === null ? null : { ...record.continuity },
    invocationId: record.invocationId,
    providerRequestId: record.providerRequestId,
    idempotencyKey: record.idempotencyKey,
    reservedAmount,
    ...(request?.priceSource && {
      price_source: request.priceSource,
      price_version: request.expectedPriceVersion,
    }),
    ...(task.feeCurrency === 'CNY' && { reserved_amount_cny: money(reservedAmount) }),
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    stopRequested: record.stopRequested,
    versionId: record.versionId,
    versionNumber: record.versionNumber,
    artifact: record.artifact === null ? null : { ...record.artifact },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  }
}

export function generationView(task: JmTaskRecord, state: JmGenerationState): JmGenerationView {
  const active = activeGenerationRecord(state)
  return {
    taskId: task.id,
    taskVersion: task.version,
    stopped: state.stoppedAt !== null,
    stoppedAt: state.stoppedAt,
    stopReason: state.stopReason,
    ...(active?.provider === 'jimeng' ? { activeJimeng: true } : {}),
    activeAttemptId: active?.attemptId ?? null,
    attempts: state.records.map((r) => attemptView(r, task)),
  }
}

export function recordOfAttempt(state: JmGenerationState, attemptId: string): JmGenerationRecord | null {
  return state.records.find((record) => record.attemptId === attemptId) ?? null
}

export async function responseFor(
  deps: JmOperationDeps,
  context: JmProjectContext,
  taskId: string,
  attemptId: string,
): Promise<{ task: JmTaskRecord; generation: JmGenerationView; attempt: JmGenerationAttemptView }> {
  const task = await requireTask(deps.store, taskId, context.scope)
  const state = stateOf(task)
  const record = recordOfAttempt(state, attemptId)
  if (!record) throw new JmError('JM_GENERATION_NOT_FOUND', '未找到对应的生成记录')
  return { task, generation: generationView(task, state), attempt: attemptView(record, task) }
}
