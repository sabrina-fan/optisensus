import { mediaSettlement } from './depth-media.js'
import { videoWork } from './depth-media-contract.js'
import { randomUUID } from 'node:crypto'
import { parseCanvasDocument } from './canvas/index.js'
import { applyDepthWriteback } from './canvas/depth-operations.js'
import { DepthDomainError } from './depth/errors.js'
import type { DepthVideoArtifact } from './depth/types.js'
import { depthJobErrorOf } from './depth-failures.js'
import type { DepthDeps } from './depth-service-types.js'
import type {
  DepthArtifactRecord,
  DepthCompleteOutcome,
  DepthInvocationRecord,
  DepthJobError,
  DepthJobRecord,
  DepthScope,
  DepthStore,
} from './depth-store-types.js'
import { buildSettlement, type BuiltSettlement } from './depth-settlement-build.js'
import { putUploadPart, uploadMediaVersion } from './imports-upload.js'
import type { PlatformAssetsClient } from './platform-assets.client.js'

const NOT_APPLICABLE = { status: 'not_applicable', reason: 'remake_reference' } as const
const OUTBOX_LEASE_MS = 60_000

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

function artifactOf(
  job: DepthJobRecord,
  video: DepthVideoArtifact,
  now: Date,
  platformVersionId: string,
  holderId: string,
): DepthArtifactRecord {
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
    platformVersionId,
    holderId,
    timeBaseNumerator: video.timeBaseNumerator,
    timeBaseDenominator: video.timeBaseDenominator,
    createdAt: now.toISOString(),
  }
}

type CanvasTarget = {
  readonly canvasId: string
  readonly baseVersion: number
}

function canvasTargetOf(job: DepthJobRecord): CanvasTarget | null {
  if (job.canvasId === null || job.canvasBaseVersion === null) return null
  return { canvasId: job.canvasId, baseVersion: job.canvasBaseVersion }
}

type PreparedCanvas = {
  readonly candidate: {
    readonly canvasId: string
    readonly expectedVersion: number
    readonly document: unknown
  }
  readonly writeback: unknown
}

type CanvasPreparation =
  | { readonly kind: 'ready'; readonly prepared: PreparedCanvas }
  | { readonly kind: 'stale' }
  | { readonly kind: 'invalid' }

async function prepareCanvas(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
  target: CanvasTarget,
): Promise<CanvasPreparation> {
  const store = await deps.depthDb.store()
  const canvas = await store.findCanvas(input.scope, target.canvasId)
  if (!canvas || canvas.status !== 'active' || canvas.version !== target.baseVersion) {
    return { kind: 'stale' }
  }
  let document: ReturnType<typeof parseCanvasDocument>
  try {
    document = parseCanvasDocument(canvas.document)
  } catch {
    return { kind: 'stale' }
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
    return { kind: 'invalid' }
  }
  return {
    kind: 'ready',
    prepared: {
      candidate: {
        canvasId: target.canvasId,
        expectedVersion: target.baseVersion,
        document: applied.document,
      },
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
    },
  }
}

type HeldObject = {
  readonly artifact: DepthArtifactRecord
  readonly outboxId: string
  readonly leaseOwner: string
  readonly platform: Pick<PlatformAssetsClient, 'releaseHold'>
  readonly caller: { readonly ownerNamespace: string; readonly actorId: string }
}

async function reserveCompensation(store: DepthStore, held: HeldObject) {
  const { artifact, outboxId, leaseOwner } = held
  const now = new Date()
  const until = new Date(now.getTime() + OUTBOX_LEASE_MS)
  if (await store.renewOutboxLease(outboxId, leaseOwner, now, until)) return { outboxId, leaseOwner }
  const reclaimed = await store.claimOutboxLease(outboxId, 'compensate', now, until)
  if (reclaimed?.leaseOwner) return { outboxId, leaseOwner: reclaimed.leaseOwner }

  // 事务提交后回读也可能失败，已提交的产物不能释放。
  const committed = await store.findArtifact({ ...artifact, workbench: 'ic' }, artifact.jobId)
  if (committed?.holderId === artifact.holderId) return null

  // 原记录可能已被 Worker 用于补偿尚未生效的持有。迟到的持有需要独立的可重试记录。
  return reserveHold(store, artifact)
}

async function compensateHold(store: DepthStore, held: HeldObject): Promise<void> {
  const lease = await reserveCompensation(store, held)
  if (!lease) return
  try {
    await held.platform.releaseHold(held.caller, held.artifact.platformVersionId, held.artifact.holderId)
    await store.markOutboxDone(lease.outboxId, new Date(), lease.leaseOwner)
  } catch {
    await store.markOutboxAttempt(lease.outboxId, new Date(), lease.leaseOwner).catch(() => undefined)
  }
}

async function reserveHold(store: DepthStore, artifact: DepthArtifactRecord) {
  const outboxId = `depth_outbox_${randomUUID()}`
  const leaseOwner = `settle:${randomUUID()}`
  const now = new Date()
  const timestamp = now.toISOString()
  await store.createOutbox({
    id: outboxId,
    workspaceId: artifact.workspaceId,
    ownerNamespace: artifact.ownerNamespace,
    workbench: 'ic',
    platformVersionId: artifact.platformVersionId,
    holderId: artifact.holderId,
    operation: 'release',
    status: 'pending',
    attempts: 0,
    leaseOwner,
    leaseExpiresAt: new Date(now.getTime() + OUTBOX_LEASE_MS).toISOString(),
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null,
  })
  return { outboxId, leaseOwner }
}

async function uploadAndHold(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
): Promise<HeldObject> {
  const store = await deps.depthDb.store()
  const platform = deps.gateway.forAssets()
  const caller = { ownerNamespace: input.job.ownerNamespace, actorId: input.job.createdByUserId }
  const uploaded = await uploadMediaVersion(
    platform,
    caller,
    {
      name: `depth-${input.job.id}.avi`,
      mimeType: built.video.contentType,
      bytes: built.video.bytes,
      sha256: built.video.sha256,
      data: built.video.data,
    },
    putUploadPart,
    { retentionClass: 'result' },
  )
  const artifactId = `artifact_${randomUUID()}`
  const holderId = `depth-holder:${artifactId}`
  const artifact = {
    ...artifactOf(input.job, built.video, input.now, uploaded.platformVersionId, holderId),
    id: artifactId,
  }
  const held: HeldObject = { artifact, ...(await reserveHold(store, artifact)), platform, caller }
  try {
    await platform.acquireHold(caller, artifact.platformVersionId, artifact.holderId)
  } catch (error) {
    await compensateHold(store, held)
    throw error
  }
  return held
}

type CommitTarget = {
  readonly writeback: unknown
  readonly canvas?: PreparedCanvas['candidate']
}

async function commitHeld(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
  held: HeldObject,
  target: CommitTarget,
): Promise<DepthCompleteOutcome> {
  const store = await deps.depthDb.store()
  try {
    return await store.completeJob({
      scope: input.scope,
      jobId: input.job.id,
      result: built.result,
      writeback: target.writeback,
      artifact: held.artifact,
      outboxId: held.outboxId,
      outboxLeaseOwner: held.leaseOwner,
      invocations: input.invocations,
      now: input.now,
      ...(target.canvas === undefined ? {} : { canvas: target.canvas }),
    })
  } catch (error) {
    await compensateHold(store, held)
    throw error
  }
}

async function finishSettlement(
  deps: DepthDeps,
  input: SettleInput,
  held: HeldObject,
  outcome: DepthCompleteOutcome,
): Promise<DepthJobRecord> {
  if (outcome.outcome === 'succeeded') return outcome.job
  const store = await deps.depthDb.store()
  await compensateHold(store, held)
  // 过期的结算已经回滚。继续核对原任务，不能把暂时失去租约当作画布冲突。
  if (outcome.outcome === 'not_pending' || outcome.outcome === 'lease_lost') {
    return outcome.job ?? (await store.findJob(input.scope, input.job.id)) ?? input.job
  }
  return failSettlement(deps, input, staleError())
}

async function completeOnCanvas(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
  target: CanvasTarget,
): Promise<DepthJobRecord> {
  const prepared = await prepareCanvas(deps, input, built, target)
  if (prepared.kind === 'stale') return failSettlement(deps, input, staleError())
  if (prepared.kind === 'invalid') return failSettlement(deps, input, writebackInvalidError())
  const held = await uploadAndHold(deps, input, built)
  const outcome = await commitHeld(deps, input, built, held, {
    writeback: prepared.prepared.writeback,
    canvas: prepared.prepared.candidate,
  })
  return finishSettlement(deps, input, held, outcome)
}

async function completeRemake(
  deps: DepthDeps,
  input: SettleInput,
  built: BuiltSettlement,
): Promise<DepthJobRecord> {
  const held = await uploadAndHold(deps, input, built)
  const outcome = await commitHeld(deps, input, built, held, { writeback: NOT_APPLICABLE })
  return finishSettlement(deps, input, held, outcome)
}

export async function settleDepthJob(deps: DepthDeps, input: SettleInput): Promise<DepthJobRecord> {
  let built: BuiltSettlement
  try {
    const work = videoWork(input.job)
    built = work
      ? await mediaSettlement(deps, input.job, work, input.outputs)
      : buildSettlement(input.job, input.outputs)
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
