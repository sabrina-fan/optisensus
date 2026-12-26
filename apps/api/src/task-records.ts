export type TaskLeaseFence = {
  readonly owner: string
  readonly token: string | null
  readonly extraWhere?: Readonly<Record<string, unknown>>
}

export type TaskLeaseRenewOptions = {
  readonly token?: string | null
  readonly now?: Date
}

export type TaskScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
}

export type TaskRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: string
  readonly taskKind: string
  readonly operation: string
  readonly intentKey: string
  readonly createdByUserId: string
  readonly requestDigest: string
  readonly traceId: string
  readonly requestJson: unknown
  readonly status: string
  readonly approvalStatus: string
  readonly requiresApproval: boolean
  readonly cancelRequested: boolean
  readonly cancelState: string | null
  readonly progress: number
  readonly submissionUnknown: boolean
  readonly executionId: string | null
  readonly executionStatus: string | null
  readonly usageId: string | null
  readonly outputJson: unknown
  readonly errorJson: unknown
  readonly retryPolicy: unknown
  readonly localAttempts: number
  readonly lastPlatformSeq: number
  readonly authorizationState: string
  readonly authorizationExpiresAt: Date
  readonly sourceAssetId: string | null
  readonly sourceVersionId: string
  readonly sourceSha256: string
  readonly sourceByteSize: number
  readonly sourceObjectVersion: string
  readonly version: number
  readonly leaseOwner: string | null
  readonly leaseToken: string | null
  readonly leaseExpiresAt: Date | null
  readonly executionReboundAt: Date | null
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly terminalAt: Date | null
}

export type OutboxRecord = {
  readonly id: string
  readonly taskId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly operation: string
  readonly status: string
  readonly attempts: number
  readonly maxAttempts: number
  readonly nextAttemptAt: Date | null
  readonly lastErrorCode: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly completedAt: Date | null
}

export type EventRecord = {
  readonly id: string
  readonly taskId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly seq: number
  readonly type: string
  readonly payload: unknown
  readonly createdAt: Date
}

const TERMINAL_TASK_STATUSES = ['succeeded', 'failed', 'cancelled'] as const

export function isTerminalTaskStatus(status: string): boolean {
  return (TERMINAL_TASK_STATUSES as readonly string[]).includes(status)
}
