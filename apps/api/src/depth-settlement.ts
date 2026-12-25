import { randomUUID } from 'node:crypto'
import { parseCanvasDocument } from './canvas/index.js'
import { applyDepthWriteback } from './canvas/depth-operations.js'
import { DepthDomainError, depthFail } from './depth/errors.js'
import { assembleDepthSegments } from './depth/segments.js'
import { computeDepthTrajectory } from './depth/trajectory.js'
import { renderDepthVideo } from './depth/video.js'
import type { DepthFrame, DepthJobResult, DepthTrajectory, DepthVideoArtifact } from './depth/types.js'
import { depthJobErrorOf } from './depth-failures.js'
import { plansOf, sampleOf } from './depth-gateway.js'
import type { DepthDeps } from './depth-service-types.js'
import type {
  DepthArtifactRecord,
  DepthCompleteOutcome,
  DepthInvocationRecord,
  DepthJobError,
  DepthJobRecord,
  DepthScope,
} from './depth-store-types.js'

const NOT_APPLICABLE = { status: 'not_applicable', reason: 'remake_reference' } as const

export type SettleInput = {
  readonly scope: DepthScope
  readonly job: DepthJobRecord
  readonly invocations: readonly DepthInvocationRecord[]
  readonly outputs: readonly unknown[]
  readonly now: Date
}

function staleError(): DepthJobError {
  return {
    code: 'DEPTH_WRITEBACK_STALE',
    message: '画布已变更或删除，深度结果未回写',
    reason: 'canvas_stale',
    status: 409,
  }
}

function writebackInvalidError(): DepthJobError {
  return {
    code: 'DEPTH_WRITEBACK_INVALID',
    message: '深度结果无法回写到当前画布',
    reason: 'writeback_invalid',
    status: 409,
  }
}

export type FailPendingInput = {
  readonly deps: DepthDeps
  readonly scope: DepthScope
  readonly job: DepthJobRecord
  readonly invocations: readonly DepthInvocationRecord[]
  readonly error: DepthJobError
  readonly now: Date
}

export async function failPendingJob(input: FailPendingInput): Promise<DepthJobRecord> {
  const { deps, scope, job, invocations, error, now } = input
  const store = await deps.depthDb.store()
  const updated = await store.updatePendingJob(
    scope,
    job.id,
    {
      status: 'failed',
      error,
      result: null,
      writeback: null,
      completedAt: now,
      invocations,
    },
    now,
  )
  return updated ?? (await store.findJob(scope, job.id)) ?? job
}

function failSettlement(deps: DepthDeps, input: SettleInput, error: DepthJobError): Promise<DepthJobRecord> {
  return failPendingJob({
    deps,
    scope: input.scope,
    job: input.job,
    invocations: input.invocations,
    error,
    now: input.now,
  })
}

type BuiltSettlement = {
  readonly result: DepthJobResult
  readonly artifact: DepthArtifactRecord
}

function depthFrameOf(frame: {
  readonly sourceFrameIndex: number
  readonly timeMs: number
  readonly width: number
  readonly height: number
  readonly depth: readonly number[]
}): DepthFrame {
  return {
    index: frame.sourceFrameIndex,
    timeMs: frame.timeMs,
    width: frame.width,
    height: frame.height,
    depth: frame.depth,
  }
}

function artifactOf(job: DepthJobRecord, video: DepthVideoArtifact, now: Date): DepthArtifactRecord {
  return {
    id: `artifact_${randomUUID()}`,
    jobId: job.id,
    workspaceId: job.workspaceId,
    ownerNamespace: job.ownerNamespace,
    projectId: job.projectId,
    kind: 'depth_video',
    contentType: 'video/x-msvideo',
    bytes: video.bytes,
    sha256: video.sha256,
    frameCount: video.frameCount,
    frameIntervalMs: video.frameIntervalMs,
    width: video.width,
    height: video.height,
    data: video.data,
    createdAt: now.toISOString(),
  }
}

function resultOf(
  job: DepthJobRecord,
  video: DepthVideoArtifact,
  assembled: ReturnType<typeof assembleDepthSegments>,
  trajectory: DepthTrajectory,
): DepthJobResult {
  return {
    source: sampleOf(job),
    frameCount: job.frameCount,
    frameIntervalMs: job.frameIntervalMs,
    dimensions: assembled.dimensions,
    segmentCount: assembled.seam.segmentCount,
    reorderedFrames: assembled.reorderedFrames,
    seam: assembled.seam,
    trajectory,
    depthVideo: {
      contentType: video.contentType,
      bytes: video.bytes,
      sha256: video.sha256,
      width: video.width,
      height: video.height,
      frameCount: video.frameCount,
      frameIntervalMs: video.frameIntervalMs,
      durationMs: video.durationMs,
    },
  }
}

function buildSettlement(job: DepthJobRecord, outputs: readonly unknown[], now: Date): BuiltSettlement {
  const plans = plansOf(job)
  if (outputs.length !== plans.length) {
    return depthFail('DEPTH_OUTPUT_INVALID', '深度分段回执数量与计划不一致')
  }
  const assembled = assembleDepthSegments({
    sample: sampleOf(job),
    frameCount: job.frameCount,
    frameIntervalMs: job.frameIntervalMs,
    plans,
    outputs,
    segmentOverlapFrames: job.segmentOverlapFrames,
  })
  const frames = assembled.frames.map(depthFrameOf)
  const trajectory = computeDepthTrajectory({
    frames,
    frameIntervalMs: job.frameIntervalMs,
    cameraMotion: job.cameraMotion,
  })
  const video = renderDepthVideo(frames, job.frameIntervalMs)
  return {
    result: resultOf(job, video, assembled, trajectory),
    artifact: artifactOf(job, video, now),
  }
}

async function finishComplete(
  deps: DepthDeps,
  input: SettleInput,
  outcome: DepthCompleteOutcome,
): Promise<DepthJobRecord> {
  if (outcome.outcome === 'succeeded') return outcome.job
  if (outcome.outcome === 'not_pending') {
    const store = await deps.depthDb.store()
    return outcome.job ?? (await store.findJob(input.scope, input.job.id)) ?? input.job
  }
  return failSettlement(deps, input, staleError())
}

type CanvasTarget = {
  readonly canvasId: string
  readonly baseVersion: number
}

function canvasTargetOf(job: DepthJobRecord): CanvasTarget | null {
  if (job.canvasId === null || job.canvasBaseVersion === null) return null
  return { canvasId: job.canvasId, baseVersion: job.canvasBaseVersion }
}

async function completeOnCanvas(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
  target: CanvasTarget,
): Promise<DepthJobRecord> {
  const store = await deps.depthDb.store()
  const canvas = await store.findCanvas(input.scope, target.canvasId)
  if (!canvas || canvas.status !== 'active' || canvas.version !== target.baseVersion) {
    return failSettlement(deps, input, staleError())
  }
  let document: ReturnType<typeof parseCanvasDocument>
  try {
    document = parseCanvasDocument(canvas.document)
  } catch {
    return failSettlement(deps, input, staleError())
  }
  let applied: ReturnType<typeof applyDepthWriteback>
  try {
    applied = applyDepthWriteback({
      document,
      projectId: input.scope.projectId,
      jobId: input.job.id,
      sourceNodeId: input.job.sourceNodeId ?? '',
      depthVideo: built.result.depthVideo,
      trajectory: built.result.trajectory,
    })
  } catch {
    return failSettlement(deps, input, writebackInvalidError())
  }
  const outcome = await store.completeJob({
    scope: input.scope,
    jobId: input.job.id,
    result: built.result,
    writeback: {
      status: 'written',
      canvasId: target.canvasId,
      sourceNodeId: input.job.sourceNodeId,
      previousVersion: target.baseVersion,
      canvasVersion: target.baseVersion + 1,
      nodeIds: applied.nodeIds,
      edgeIds: applied.edgeIds,
      media: applied.media,
    },
    artifact: built.artifact,
    invocations: input.invocations,
    now: input.now,
    canvas: {
      canvasId: target.canvasId,
      expectedVersion: target.baseVersion,
      document: applied.document,
    },
  })
  return finishComplete(deps, input, outcome)
}

async function completeRemake(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
): Promise<DepthJobRecord> {
  const store = await deps.depthDb.store()
  const outcome = await store.completeJob({
    scope: input.scope,
    jobId: input.job.id,
    result: built.result,
    writeback: NOT_APPLICABLE,
    artifact: built.artifact,
    invocations: input.invocations,
    now: input.now,
  })
  return finishComplete(deps, input, outcome)
}

export async function settleDepthJob(deps: DepthDeps, input: SettleInput): Promise<DepthJobRecord> {
  let built: BuiltSettlement
  try {
    built = buildSettlement(input.job, input.outputs, input.now)
  } catch (error) {
    if (error instanceof DepthDomainError) {
      return failSettlement(deps, input, depthJobErrorOf(error, 'depth_settlement_failed'))
    }
    throw error
  }
  if (input.job.trigger === 'remake') return completeRemake(deps, input, built)
  const target = canvasTargetOf(input.job)
  if (target === null) {
    return failSettlement(deps, input, writebackInvalidError())
  }
  return completeOnCanvas(deps, input, built, target)
}
