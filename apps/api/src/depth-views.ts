import type { DepthInvocationRecord, DepthJobError, DepthJobRecord } from './depth-store-types.js'

type DepthInvocationView = {
  readonly segmentIndex: number
  readonly startFrame: number
  readonly endFrame: number
  readonly frameCount: number
  readonly status: string
  readonly invocationId?: string
  readonly errorCode?: string
  readonly errorMessage?: string
  readonly cancelErrorCode?: string
}

export type DepthJobView = {
  readonly id: string
  readonly trigger: string
  readonly status: string
  readonly purpose: string
  readonly profileKey: string
  readonly projectId: string
  readonly source: {
    readonly assetId: string
    readonly versionId: string
    readonly sha256: string
    readonly mediaType: string
  }
  readonly canvasId: string | null
  readonly sourceNodeId: string | null
  readonly canvasBaseVersion: number | null
  readonly referenceId: string | null
  readonly frameCount: number
  readonly frameIntervalMs: number
  readonly segmentFrameLimit: number
  readonly segmentOverlapFrames: number
  readonly segmentCount: number
  readonly includeMotionTrack: boolean
  readonly parameters: Readonly<Record<string, unknown>>
  readonly cameraMotion: readonly { frame: number; dx: number; dy: number }[]
  readonly invocations: readonly DepthInvocationView[]
  readonly result: DepthJobRecord['result']
  readonly error: DepthJobError | null
  readonly writeback: unknown
  readonly createdAt: string
  readonly updatedAt: string
  readonly deadlineAt: string
  readonly submittedAt: string | null
  readonly completedAt: string | null
  readonly cancelRequestedAt: string | null
  readonly videoAvailable: boolean
}

function invocationView(record: DepthInvocationRecord): DepthInvocationView {
  return {
    segmentIndex: record.segmentIndex,
    startFrame: record.startFrame,
    endFrame: record.endFrame,
    frameCount: record.frameCount,
    status: record.status,
    ...(record.invocationId === undefined ? {} : { invocationId: record.invocationId }),
    ...(record.errorCode === undefined ? {} : { errorCode: record.errorCode }),
    ...(record.errorMessage === undefined ? {} : { errorMessage: record.errorMessage }),
    ...(record.cancelErrorCode === undefined ? {} : { cancelErrorCode: record.cancelErrorCode }),
  }
}

export function jobView(job: DepthJobRecord): DepthJobView {
  return {
    id: job.id,
    trigger: job.trigger,
    status: job.status,
    purpose: job.purpose,
    profileKey: job.profileKey,
    projectId: job.projectId,
    source: {
      assetId: job.sourceAssetId,
      versionId: job.sourceVersionId,
      sha256: job.sourceSha256,
      mediaType: job.sourceMediaType,
    },
    canvasId: job.canvasId,
    sourceNodeId: job.sourceNodeId,
    canvasBaseVersion: job.canvasBaseVersion,
    referenceId: job.referenceId,
    frameCount: job.frameCount,
    frameIntervalMs: job.frameIntervalMs,
    segmentFrameLimit: job.segmentFrameLimit,
    segmentOverlapFrames: job.segmentOverlapFrames,
    segmentCount: job.invocations.length,
    includeMotionTrack: job.includeMotionTrack,
    parameters: job.parameters,
    cameraMotion: job.cameraMotion.map((key) => ({ ...key })),
    invocations: job.invocations.map(invocationView),
    result: job.result,
    error: job.error,
    writeback: job.writeback,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    deadlineAt: job.deadlineAt,
    submittedAt: job.submittedAt,
    completedAt: job.completedAt,
    cancelRequestedAt: job.cancelRequestedAt,
    videoAvailable: job.status === 'succeeded' && job.result !== null,
  }
}
