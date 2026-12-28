import { reservationCny } from './budget-cny.js'
import type { BudgetReservationRecord } from './budget-records.js'
import { frameJobRequestOf, MAX_FRAME_ATTACHMENTS } from './frame-job-policy.js'
import type { FrameAttachmentEvidence } from './frame-attachments.js'
import type { FrameMappingContext, FramePlayerVersion } from './frame-context.js'
import type { MediaTime, OutputSpec, SelectionPolicy } from './mp-003-contract.js'
import { taskRequestOf, taskView, type TaskRetryPolicy, type TaskView } from './task-policy.js'
import type { OutboxRecord, TaskRecord } from './task-records.js'

type ReservationView = {
  readonly reservationId: string
  readonly model: string
  readonly unit: string
  readonly status: string
  readonly estimatedAmount: number
  readonly measuredQuantity: number | null
  readonly settledAmount: number
  readonly reversedAmount: number
  readonly releaseReason: string | null
  readonly executionId: string | null
  readonly usageId: string | null
}

export type FrameJobView = {
  readonly jobId: string
  readonly intentKey: string
  readonly taskKind: string
  readonly operation: string
  readonly status: string
  readonly progress: number
  readonly executionId: string | null
  readonly executionStatus: string | null
  readonly usageId: string | null
  readonly output: unknown
  readonly error: unknown
  readonly cancelRequested: boolean
  readonly cancelState: string | null
  readonly intentContext: {
    readonly projectRevision: number
    readonly playerVersion: FramePlayerVersion
    readonly mapping: FrameMappingContext
    readonly requestPoint: MediaTime
    readonly attachmentsBefore: number
    readonly attachmentCount: number
    readonly attachments: readonly FrameAttachmentEvidence[]
  }
  readonly source: {
    readonly assetId: string | null
    readonly versionId: string
    readonly sha256: string
    readonly byteSize: number
    readonly objectVersion: string
    readonly authorizationState: string
    readonly authorizationExpiresAt: string
    readonly width?: number
    readonly height?: number
  }
  readonly selection: SelectionPolicy
  readonly outputPolicy: OutputSpec
  readonly writePolicy: { readonly contentType: string; readonly maxBytes: number }
  readonly retryPolicy: TaskRetryPolicy
  readonly attempts: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly terminalAt: string | null
  readonly outbox: TaskView['outbox']
  readonly budget: { readonly reservations: readonly ReservationView[] }
  readonly reconciliation: {
    readonly businessTask: 'recorded'
    readonly businessAttempts: number
    readonly platformExecution: 'recorded' | 'unknown' | 'not_started'
    readonly platformAttempts: 'unknown'
    readonly attachments: {
      readonly before: number
      readonly attached: number
      readonly total: number
      readonly limit: number
    }
    readonly registration: 'recorded' | 'not_executed' | 'unknown'
    readonly settlement: 'not_required' | 'reserved' | 'settled' | 'released' | 'unknown'
  }
}

function reservationView(reservation: BudgetReservationRecord): ReservationView {
  return {
    reservationId: reservation.id,
    model: reservation.model,
    unit: reservation.unit,
    status: reservation.status,
    estimatedAmount: reservation.estimatedAmount,
    ...reservationCny(reservation),
    measuredQuantity: reservation.measuredQuantity,
    settledAmount: reservation.settledAmount,
    reversedAmount: reservation.reversedAmount,
    releaseReason: reservation.releaseReason,
    executionId: reservation.executionId,
    usageId: reservation.usageId,
  }
}

function platformExecutionState(task: TaskRecord): 'recorded' | 'unknown' | 'not_started' {
  if (task.executionId !== null) return 'recorded'
  if (task.submissionUnknown || task.localAttempts > 0) return 'unknown'
  return 'not_started'
}

function registrationState(task: TaskRecord): 'recorded' | 'not_executed' | 'unknown' {
  if (task.outputJson !== null && task.outputJson !== undefined) return 'recorded'
  if (task.status === 'failed' || task.status === 'cancelled') return 'not_executed'
  return 'unknown'
}

function settlementState(
  reservations: readonly BudgetReservationRecord[],
): 'not_required' | 'reserved' | 'settled' | 'released' | 'unknown' {
  if (reservations.length === 0) return 'not_required'
  if (reservations.every((entry) => entry.status === 'settled')) return 'settled'
  if (reservations.every((entry) => entry.status === 'released')) return 'released'
  if (reservations.every((entry) => entry.status === 'reserved')) return 'reserved'
  return 'unknown'
}

function sourceView(task: TaskRecord, request: ReturnType<typeof taskRequestOf>): FrameJobView['source'] {
  return {
    assetId: task.sourceAssetId,
    versionId: task.sourceVersionId,
    sha256: task.sourceSha256,
    byteSize: task.sourceByteSize,
    objectVersion: task.sourceObjectVersion,
    authorizationState: task.authorizationState,
    authorizationExpiresAt: task.authorizationExpiresAt.toISOString(),
    ...(request.source.width === undefined ? {} : { width: request.source.width }),
    ...(request.source.height === undefined ? {} : { height: request.source.height }),
  }
}

export function frameJobView(
  task: TaskRecord,
  outbox: readonly OutboxRecord[],
  reservations: readonly BudgetReservationRecord[],
): FrameJobView {
  const request = taskRequestOf(task.requestJson)
  const { frameContext, requestPoint } = frameJobRequestOf(request)
  const base = taskView(task, outbox)
  const attachments = request.attachments ?? []
  const attachmentCount = attachments.length > 0 ? attachments.length : frameContext.attachmentsBefore + 1
  return {
    jobId: base.id,
    intentKey: base.intentKey,
    taskKind: base.taskKind,
    operation: base.operation,
    status: base.status,
    progress: base.progress,
    executionId: base.executionId,
    executionStatus: base.executionStatus,
    usageId: base.usageId,
    output: base.output,
    error: base.error,
    cancelRequested: base.cancelRequested,
    cancelState: base.cancelState,
    intentContext: {
      projectRevision: frameContext.projectRevision,
      playerVersion: { ...frameContext.playerVersion },
      mapping: { ...frameContext.mapping },
      requestPoint: { ...requestPoint },
      attachmentsBefore: frameContext.attachmentsBefore,
      attachmentCount,
      attachments,
    },
    source: sourceView(task, request),
    selection: request.selection,
    outputPolicy: request.output,
    writePolicy: request.write,
    retryPolicy: request.retryPolicy,
    attempts: base.attempts,
    createdAt: base.createdAt,
    updatedAt: base.updatedAt,
    terminalAt: base.terminalAt,
    outbox: base.outbox,
    budget: { reservations: reservations.map(reservationView) },
    reconciliation: {
      businessTask: 'recorded',
      businessAttempts: base.attempts,
      platformExecution: platformExecutionState(task),
      platformAttempts: 'unknown',
      attachments: {
        before: frameContext.attachmentsBefore,
        attached: attachments.length > 0 ? 1 : 1,
        total: attachmentCount,
        limit: MAX_FRAME_ATTACHMENTS,
      },
      registration: registrationState(task),
      settlement: settlementState(reservations),
    },
  }
}

export function isFrameJobTask(task: TaskRecord): boolean {
  try {
    const request = taskRequestOf(task.requestJson)
    frameJobRequestOf(request)
    return true
  } catch {
    return false
  }
}
