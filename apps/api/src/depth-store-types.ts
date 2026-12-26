import type { DepthCameraKey, DepthJobResult, DepthJobStatus, DepthTrigger } from './depth/types.js'

export type DepthScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly workbench: 'ic'
}

export type DepthJobError = {
  readonly code: string
  readonly message: string
  readonly reason?: string
  readonly status?: number
}

export type DepthInvocationStatus =
  | 'not_submitted'
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'interrupted'
  | 'unknown'

export type DepthInvocationRecord = {
  readonly segmentIndex: number
  readonly startFrame: number
  readonly endFrame: number
  readonly frameCount: number
  readonly status: DepthInvocationStatus
  readonly invocationId?: string
  readonly errorCode?: string
  readonly errorMessage?: string
  readonly cancelErrorCode?: string
}

export type DepthJobRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly projectId: string
  readonly trigger: DepthTrigger
  readonly sourceAssetId: string
  readonly sourceVersionId: string
  readonly sourceSha256: string
  readonly sourceMediaType: string
  readonly canvasId: string | null
  readonly sourceNodeId: string | null
  readonly canvasBaseVersion: number | null
  readonly referenceId: string | null
  readonly idempotencyKey: string
  readonly requestHash: string
  readonly request: unknown
  readonly status: DepthJobStatus
  readonly purpose: string
  readonly profileKey: string
  readonly parameters: Record<string, unknown>
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly segmentFrameLimit: number
  readonly segmentOverlapFrames: number
  readonly includeMotionTrack: boolean
  readonly cameraMotion: readonly DepthCameraKey[]
  readonly invocations: readonly DepthInvocationRecord[]
  readonly result: DepthJobResult | null
  readonly error: DepthJobError | null
  readonly writeback: unknown
  readonly createdByUserId: string
  readonly deadlineAt: string
  readonly submittedAt: string | null
  readonly completedAt: string | null
  readonly cancelRequestedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type DepthArtifactRecord = {
  readonly id: string
  readonly jobId: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly projectId: string
  readonly kind: 'depth_video'
  readonly contentType: 'video/x-msvideo'
  readonly bytes: number
  readonly sha256: string
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly width: number
  readonly height: number
  readonly platformVersionId: string
  readonly holderId: string
  readonly timeBaseNumerator: number
  readonly timeBaseDenominator: number
  readonly createdAt: string
}

export type DepthHoldOutboxRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: 'ic'
  readonly platformVersionId: string
  readonly holderId: string
  readonly operation: 'release'
  readonly status: 'pending' | 'done'
  readonly attempts: number
  readonly leaseOwner: string | null
  readonly leaseExpiresAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
  readonly completedAt: string | null
}

export type DepthCanvasRecord = {
  readonly id: string
  readonly version: number
  readonly status: string
  readonly document: unknown
  readonly updatedAt: string
}

export type DepthPendingPatch = {
  readonly invocations?: readonly DepthInvocationRecord[]
  readonly submittedAt?: Date
  readonly status?: 'failed' | 'timed_out' | 'cancelled'
  readonly error?: DepthJobError
  readonly result?: null
  readonly writeback?: null
  readonly completedAt?: Date
  readonly cancelRequestedAt?: Date
}

export type DepthCompleteInput = {
  readonly scope: DepthScope
  readonly jobId: string
  readonly result: DepthJobResult
  readonly writeback: unknown
  readonly artifact: DepthArtifactRecord
  readonly outboxId: string
  readonly outboxLeaseOwner: string
  readonly invocations: readonly DepthInvocationRecord[]
  readonly now: Date
  readonly canvas?: {
    readonly canvasId: string
    readonly expectedVersion: number
    readonly document: unknown
  }
}

export type DepthCompleteOutcome =
  | {
      readonly outcome: 'succeeded'
      readonly job: DepthJobRecord
      readonly canvas?: { id: string; version: number; document: unknown; updatedAt: string }
    }
  | { readonly outcome: 'not_pending' | 'lease_lost'; readonly job: DepthJobRecord | null }
  | { readonly outcome: 'canvas_conflict'; readonly job: DepthJobRecord | null }

export type DepthStore = {
  findJobByKey(scope: DepthScope, idempotencyKey: string): Promise<DepthJobRecord | null>
  findJob(scope: DepthScope, jobId: string): Promise<DepthJobRecord | null>
  listJobs(scope: DepthScope): Promise<DepthJobRecord[]>
  createJob(record: DepthJobRecord): Promise<{ record: DepthJobRecord; created: boolean }>
  updatePendingJob(
    scope: DepthScope,
    jobId: string,
    patch: DepthPendingPatch,
    now: Date,
  ): Promise<DepthJobRecord | null>
  completeJob(input: DepthCompleteInput): Promise<DepthCompleteOutcome>
  createOutbox(record: DepthHoldOutboxRecord): Promise<void>
  claimableOutbox(now: Date, limit: number): Promise<DepthHoldOutboxRecord[]>
  claimOutboxLease(
    id: string,
    owner: string,
    now: Date,
    expiresAt: Date,
  ): Promise<DepthHoldOutboxRecord | null>
  renewOutboxLease(id: string, owner: string, now: Date, expiresAt: Date): Promise<boolean>
  releaseOutboxLease(id: string, owner: string, now: Date): Promise<boolean>
  markOutboxDone(id: string, now: Date, owner: string): Promise<boolean>
  markOutboxAttempt(id: string, now: Date, owner: string): Promise<boolean>
  findArtifact(scope: DepthScope, jobId: string): Promise<DepthArtifactRecord | null>
  findCanvas(scope: DepthScope, canvasId: string): Promise<DepthCanvasRecord | null>
  disconnect(): Promise<void>
}
