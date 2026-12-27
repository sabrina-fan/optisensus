import { videoWork, videoInput } from './depth-media-contract.js'
import { createHash } from 'node:crypto'
import { AccessError } from './access-policy.js'
import type { ModelGatewayCaller } from './model-gateway.client.js'
import type { ModelGatewayApi } from './platform-gateway.service.js'
import { platformTraceId, type ModelInvocationInput } from './mp-005-contract.js'
import type { ModelInvocationView } from './mp-005-views.js'
import { currentTraceId } from './observability-context.js'
import { planDepthSegments } from './depth/segments.js'
import type { DepthSample, DepthSegmentPlan } from './depth/types.js'
import type { DepthInvocationRecord, DepthInvocationStatus, DepthJobRecord } from './depth-store-types.js'

export const DEPTH_PURPOSE = 'vision.depth'

export function traceOf(): string {
  return platformTraceId(currentTraceId())
}

export function sampleOf(job: DepthJobRecord): DepthSample {
  return {
    assetVersionId: job.sourceVersionId,
    digest: job.sourceSha256,
    mediaType: job.sourceMediaType,
  }
}

export function plansOf(job: DepthJobRecord): DepthSegmentPlan[] {
  if (videoWork(job))
    return [
      {
        index: 0,
        startFrame: 0,
        endFrame: job.frameCount,
        frameCount: job.frameCount,
        overlapsPrevious: false,
      },
    ]
  return planDepthSegments(job.frameCount, {
    segmentFrameLimit: job.segmentFrameLimit,
    segmentOverlapFrames: job.segmentOverlapFrames,
  })
}

function segmentKey(job: DepthJobRecord, plan: DepthSegmentPlan, total: number): string {
  if (total <= 1) return job.idempotencyKey
  const digest = createHash('sha256')
    .update(`${job.idempotencyKey}:${plan.index}:${plan.startFrame}:${plan.endFrame}`, 'utf8')
    .digest('hex')
  return `depth-seg-${digest.slice(0, 48)}`
}

function segmentParameters(
  job: DepthJobRecord,
  plan: DepthSegmentPlan,
  total: number,
): Record<string, unknown> {
  if (total <= 1) return { ...job.parameters }
  return {
    ...job.parameters,
    depthRangeStartFrame: plan.startFrame,
    depthRangeEndFrame: plan.endFrame,
  }
}

export function segmentInvocationInput(
  job: DepthJobRecord,
  plan: DepthSegmentPlan,
  total: number,
): ModelInvocationInput {
  const work = videoWork(job)
  if (work)
    return {
      purpose: DEPTH_PURPOSE,
      profileKey: job.profileKey,
      idempotencyKey: job.idempotencyKey,
      expectedModel: work.expectedModel,
      parameters: {},
      input: { mediaTool: videoInput(work) },
    }
  return {
    purpose: DEPTH_PURPOSE,
    profileKey: job.profileKey,
    idempotencyKey: segmentKey(job, plan, total),
    parameters: segmentParameters(job, plan, total),
    input: {
      depth: {
        sample: sampleOf(job),
        frameCount: plan.frameCount,
        frameIntervalMs: job.frameIntervalMs,
      },
    },
  }
}

function mappedStatus(status: string): DepthInvocationStatus {
  switch (status) {
    case 'pending':
    case 'running':
    case 'succeeded':
    case 'failed':
    case 'cancelled':
    case 'interrupted':
      return status
    default:
      return 'unknown'
  }
}

function withoutCancelError(entry: DepthInvocationRecord): Omit<DepthInvocationRecord, 'cancelErrorCode'> {
  const { segmentIndex, startFrame, endFrame, frameCount, status, invocationId, errorCode, errorMessage } =
    entry
  return {
    segmentIndex,
    startFrame,
    endFrame,
    frameCount,
    status,
    ...(invocationId === undefined ? {} : { invocationId }),
    ...(errorCode === undefined ? {} : { errorCode }),
    ...(errorMessage === undefined ? {} : { errorMessage }),
  }
}

export function replaceInvocation(
  invocations: readonly DepthInvocationRecord[],
  index: number,
  next: DepthInvocationRecord,
): DepthInvocationRecord[] {
  return invocations.map((entry, position) => (position === index ? next : entry))
}

export function invocationRecordOf(
  entry: DepthInvocationRecord,
  view: ModelInvocationView,
): DepthInvocationRecord {
  const errorCode = view.error?.code
  const base = withoutCancelError(entry)
  return {
    ...base,
    invocationId: view.invocationId,
    status: mappedStatus(view.status),
    ...(errorCode === undefined ? {} : { errorCode }),
  }
}

function canCancel(entry: DepthInvocationRecord): boolean {
  if (entry.invocationId === undefined) return false
  return (
    entry.status === 'pending' ||
    entry.status === 'running' ||
    entry.status === 'unknown' ||
    entry.status === 'not_submitted'
  )
}

function cancelFailure(error: unknown): string {
  return error instanceof AccessError ? error.code : 'MODEL_CANCEL_FAILED'
}

async function cancelOne(
  client: ModelGatewayApi,
  caller: ModelGatewayCaller,
  entry: DepthInvocationRecord,
  trace: string,
): Promise<DepthInvocationRecord> {
  if (entry.invocationId === undefined) return entry
  try {
    const view = await client.cancelInvocation(caller, entry.invocationId, trace)
    return { ...withoutCancelError(entry), status: mappedStatus(view.status) }
  } catch (error) {
    return { ...entry, cancelErrorCode: cancelFailure(error) }
  }
}

export async function cancelInvocations(
  client: ModelGatewayApi,
  caller: ModelGatewayCaller,
  invocations: readonly DepthInvocationRecord[],
  trace: string,
): Promise<DepthInvocationRecord[]> {
  const next: DepthInvocationRecord[] = []
  for (const entry of invocations) {
    next.push(canCancel(entry) ? await cancelOne(client, caller, entry, trace) : entry)
  }
  return next
}
