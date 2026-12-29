import type { FrameAttachmentEvidence } from './frame-attachments.js'
import type { TaskFrameContext } from './frame-context.js'
import type { OutputSpec, SelectionPolicy } from './mp-003-contract.js'

export type TaskRetryPolicy = {
  readonly maxAttempts: number
  readonly baseDelayMs: number
  readonly maxDelayMs: number
  readonly retryOn: readonly string[]
}

export type TaskRequest = {
  readonly contractVersion: '0.2.0'
  readonly taskKind: string
  readonly operation: 'media.frame'
  readonly source: {
    readonly assetId?: string
    readonly versionId: string
    readonly sha256: string
    readonly byteSize: number
    readonly objectVersion: string
    readonly authorizationExpiresAt: string
    readonly width?: number
    readonly height?: number
  }
  readonly selection: SelectionPolicy
  readonly output: OutputSpec
  readonly write: { readonly contentType: 'image/jpeg' | 'image/png'; readonly maxBytes: number }
  readonly retryPolicy: TaskRetryPolicy
  readonly requiresApproval: boolean
  readonly frameContext?: TaskFrameContext
  readonly attachments?: readonly FrameAttachmentEvidence[]
}

export type TaskErrorCode =
  | 'INVALID_INPUT'
  | 'TASK_NOT_FOUND'
  | 'INTENT_CONFLICT'
  | 'APPROVAL_NOT_PENDING'
  | 'TASK_ALREADY_TERMINAL'
  | 'TASK_ACTION_FORBIDDEN'
  | 'TASK_NOT_FAILED'
  | 'AUTHORIZATION_CONFLICT'
  | 'PRICING_RULE_MISSING'
  | 'PRICING_RULE_CHANGED'
  | 'BUDGET_ACCOUNT_MISSING'
  | 'BUDGET_EXCEEDED'
  | 'BUDGET_LIMIT_BELOW_USED'
  | 'BUDGET_ACCOUNT_INCONSISTENT'
  | 'BUDGET_CONFLICT'
  | 'BUDGET_REVIEW_NOT_FOUND'
  | 'BUDGET_REVIEW_CONFLICT'
  | 'RESERVATION_NOT_FOUND'
  | 'RESERVATION_NOT_SETTLED'
  | 'REVERSAL_EXCEEDS_SETTLED'
  | 'LEDGER_IDEMPOTENCY_CONFLICT'
  | 'ATTACHMENT_LIMIT_REACHED'
  | 'PROJECT_REVISION_STALE'
  | 'SOURCE_AUTHORIZATION_INVALID'
  | 'SOURCE_NOT_READY'

export class TaskError extends Error {
  override readonly name = 'TaskError'
  readonly code: TaskErrorCode

  constructor(code: TaskErrorCode, message: string) {
    super(message)
    this.code = code
  }
}
