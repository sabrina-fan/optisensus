import { prepareMediaJob, type DepthJobDraft } from './depth-media.js'
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { accessFail, type AccessResult } from './access-policy.js'
import { AssetDatabaseService } from './asset-database.service.js'
import { DepthDatabaseService } from './depth-database.service.js'
import { authorizeDepth, deadlineOf, resolveDepthTarget, type DepthRoute } from './depth-context.js'
import { depthGateway } from './depth-client.js'
import { runDepth } from './depth-failures.js'
import { cancelInvocations, traceOf, DEPTH_PURPOSE } from './depth-gateway.js'
import { reconcileDepthJob, submitDepthJob } from './depth-reconcile.js'
import { parseDepthSubmitBody, type DepthSubmitRequest, type ParsedDepthSubmit } from './depth-request.js'
import type { DepthDeps, DepthAccess } from './depth-service-types.js'
import type { DepthJobRecord, DepthInvocationRecord } from './depth-store-types.js'
import { jobView } from './depth-views.js'
import { planDepthSegments } from './depth/segments.js'
import { openVideoStream, type DepthVideoStream } from './depth-video-source.js'
import { RemakeDatabaseService } from './remake-database.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'
import { PlatformGatewayService } from './platform-gateway.service.js'

export type { DepthRoute } from './depth-context.js'

export type { DepthVideoStream } from './depth-video-source.js'

const CANCELLED_ERROR = {
  code: 'DEPTH_CANCELLED',
  message: '深度任务已取消，未回写画布',
  reason: 'cancelled',
} as const

function initialInvocations(request: DepthSubmitRequest): DepthInvocationRecord[] {
  return planDepthSegments(request.frameCount, {
    segmentFrameLimit: request.segmentFrameLimit,
    segmentOverlapFrames: request.segmentOverlapFrames,
  }).map((plan) => ({
    segmentIndex: plan.index,
    startFrame: plan.startFrame,
    endFrame: plan.endFrame,
    frameCount: plan.frameCount,
    status: 'not_submitted',
  }))
}

function newJobDraft(
  access: DepthAccess,
  parsed: ParsedDepthSubmit,
  target: Awaited<ReturnType<typeof resolveDepthTarget>>,
): DepthJobDraft {
  const request = parsed.request
  return {
    id: `depth_${randomUUID()}`,
    workspaceId: access.scope.workspaceId,
    ownerNamespace: access.scope.ownerNamespace,
    workbench: 'ic',
    projectId: access.scope.projectId,
    trigger: target.trigger,
    sourceAssetId: target.sourceAssetId,
    sourceVersionId: target.sourceVersionId,
    sourceSha256: target.sourceSha256,
    sourceMediaType: target.sourceMediaType,
    canvasId: target.canvasId,
    sourceNodeId: target.sourceNodeId,
    canvasBaseVersion: target.canvasBaseVersion,
    referenceId: target.referenceId,
    idempotencyKey: request.idempotencyKey,
    requestHash: parsed.requestHash,
    request: parsed.requestJson,
    status: 'pending',
    purpose: DEPTH_PURPOSE,
    profileKey: request.profileKey,
    parameters: request.parameters,
    frameCount: request.frameCount,
    frameIntervalMs: request.frameIntervalMs,
    segmentFrameLimit: request.segmentFrameLimit,
    segmentOverlapFrames: request.segmentOverlapFrames,
    includeMotionTrack: true,
    cameraMotion: request.cameraMotion,
    invocations: initialInvocations(request),
    result: null,
    error: null,
    writeback: null,
    createdByUserId: access.userId,
    submittedAt: null,
    completedAt: null,
    cancelRequestedAt: null,
  }
}

function raiseSubmitRejection(job: DepthJobRecord): void {
  const error = job.error
  if (job.status !== 'failed' || error === null) return
  const status = error.status
  if (status === undefined || status < 400 || status >= 500) return
  accessFail(error.code, error.message, status, error.reason ?? 'depth_submit_failed')
}

// 只协调本进程的工作片准备。各请求独立授权、查库，跨进程仍由数据库唯一键裁决。
const preparations = new Map<string, Promise<void>>()

async function recheckSubmit(deps: DepthDeps, route: DepthRoute, access: DepthAccess) {
  const current = await authorizeDepth(deps, route, 'depth_jobs.submit', true)
  if (
    current.userId !== access.userId ||
    current.scope.ownerNamespace !== access.scope.ownerNamespace ||
    current.scope.workspaceId !== access.scope.workspaceId ||
    current.scope.projectId !== access.scope.projectId
  )
    accessFail('DEPTH_SCOPE_CHANGED', '深度任务授权范围已变化，请重新确认', 403, 'depth_scope_changed')
}

async function createDepthJob(
  deps: DepthDeps,
  access: DepthAccess,
  parsed: ParsedDepthSubmit,
  route: DepthRoute,
) {
  const store = await deps.depthDb.store()
  const existing = await store.findJobByKey(access.scope, parsed.request.idempotencyKey)
  if (existing) return { created: false, record: existing }
  const target = await resolveDepthTarget(deps, access.scope, parsed.request)
  const draft = newJobDraft(access, parsed, target)
  const record = await prepareMediaJob(deps, access, draft, parsed.request.expectedModel)
  if (Object.hasOwn(parsed.request.parameters, 'videoDepth')) await recheckSubmit(deps, route, access)
  // 工作片准备有独立限时，模型期限从准备完成后起算。
  const now = new Date()
  return store.createJob({
    ...record,
    deadlineAt: deadlineOf(now).toISOString(),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  })
}

async function prepareOnce(
  deps: DepthDeps,
  access: DepthAccess,
  parsed: ParsedDepthSubmit,
  route: DepthRoute,
) {
  if (!Object.hasOwn(parsed.request.parameters, 'videoDepth'))
    return createDepthJob(deps, access, parsed, route)
  const key = JSON.stringify([access.scope, parsed.request.idempotencyKey])
  const previous = preparations.get(key)
  const ready = previous ? previous.then(() => recheckSubmit(deps, route, access)) : Promise.resolve()
  const task = ready.then(() => createDepthJob(deps, access, parsed, route))
  const done = task.then(
    () => {},
    () => {},
  )
  preparations.set(key, done)
  try {
    return await task
  } finally {
    if (preparations.get(key) === done) preparations.delete(key)
  }
}

@Injectable()
export class DepthService {
  private readonly deps: DepthDeps

  constructor(
    @Inject(WorkbenchAccessService) workbench: WorkbenchAccessService,
    @Inject(PlatformGatewayService) gateway: PlatformGatewayService,
    @Inject(AssetDatabaseService) assets: AssetDatabaseService,
    @Inject(RemakeDatabaseService) remakes: RemakeDatabaseService,
    @Inject(DepthDatabaseService) depthDb: DepthDatabaseService,
  ) {
    this.deps = { workbench, gateway, assets, remakes, depthDb }
  }

  async submit(route: DepthRoute, body: unknown): Promise<AccessResult> {
    return runDepth(async () => {
      const access = await authorizeDepth(this.deps, route, 'depth_jobs.submit', true)
      const parsed = parseDepthSubmitBody(body)
      const created = await prepareOnce(this.deps, access, parsed, route)
      if (!created.created) return replayOrConflict(created.record, parsed)
      const final = await submitDepthJob(this.deps, access, created.record, new Date())
      raiseSubmitRejection(final)
      return { status: 202, body: { status: 'ok', replayed: false, job: jobView(final) } }
    })
  }

  async listJobs(route: DepthRoute): Promise<AccessResult> {
    return runDepth(async () => {
      const access = await authorizeDepth(this.deps, route, 'depth_jobs.list', false)
      const store = await this.deps.depthDb.store()
      const jobs = await store.listJobs(access.scope)
      return { status: 200, body: { status: 'ok', jobs: jobs.map(jobView) } }
    })
  }

  async getJob(route: DepthRoute, jobId: string): Promise<AccessResult> {
    return runDepth(async () => {
      const access = await authorizeDepth(this.deps, route, 'depth_jobs.get', false)
      const job = await requireJob(this.deps, access, jobId)
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  async reconcileJob(route: DepthRoute, jobId: string): Promise<AccessResult> {
    return runDepth(async () => {
      const access = await authorizeDepth(this.deps, route, 'depth_jobs.reconcile', true)
      const job = await reconcileDepthJob(this.deps, access, jobId)
      return { status: 200, body: { status: 'ok', job: jobView(job) } }
    })
  }

  async cancelJob(route: DepthRoute, jobId: string): Promise<AccessResult> {
    return runDepth(async () => {
      const access = await authorizeDepth(this.deps, route, 'depth_jobs.cancel', true)
      const job = await requireJob(this.deps, access, jobId)
      if (job.status === 'cancelled') {
        return { status: 200, body: { status: 'ok', replayed: true, job: jobView(job) } }
      }
      if (job.status !== 'pending') {
        accessFail('DEPTH_JOB_NOT_CANCELLABLE', '深度任务已结束，无法取消', 409, 'job_not_cancellable')
      }
      const updated = await cancelPendingJob(this.deps, access, job)
      if (updated.status === 'cancelled') {
        return { status: 202, body: { status: 'ok', replayed: false, job: jobView(updated) } }
      }
      return { status: 200, body: { status: 'ok', replayed: true, job: jobView(updated) } }
    })
  }

  async prepareVideoStream(
    route: DepthRoute,
    jobId: string,
    signal?: AbortSignal,
  ): Promise<DepthVideoStream> {
    return runDepth(async () => {
      const access = await authorizeDepth(this.deps, route, 'depth_jobs.video', false)
      const job = await requireJob(this.deps, access, jobId)
      if (job.status !== 'succeeded') {
        accessFail('DEPTH_JOB_NOT_SUCCEEDED', '深度任务未成功，暂无深度视频', 409, 'job_not_succeeded')
      }
      const store = await this.deps.depthDb.store()
      const artifact = await store.findArtifact(access.scope, job.id)
      if (!artifact) {
        accessFail('DEPTH_ARTIFACT_NOT_FOUND', '深度视频不存在', 404, 'artifact_not_found')
      }
      const platform = this.deps.gateway.forAssets()
      const grant = await platform.issueReadGrant(access.caller, artifact.platformVersionId, 'transfer')
      return openVideoStream(job.id, artifact, grant, signal)
    })
  }
}

function replayOrConflict(existing: DepthJobRecord, parsed: ParsedDepthSubmit): AccessResult {
  if (existing.requestHash !== parsed.requestHash) {
    accessFail('DEPTH_IDEMPOTENCY_CONFLICT', '幂等键对应不同深度请求', 409, 'depth_idempotency_conflict')
  }
  return {
    status: 200,
    body: { status: 'ok', replayed: true, job: jobView(existing) },
  }
}

async function requireJob(deps: DepthDeps, access: DepthAccess, jobId: string): Promise<DepthJobRecord> {
  const store = await deps.depthDb.store()
  const job = await store.findJob(access.scope, jobId)
  if (!job) accessFail('DEPTH_JOB_NOT_FOUND', '深度任务不存在或无权访问', 404, 'depth_job_not_found')
  return job
}

async function cancelPendingJob(
  deps: DepthDeps,
  access: DepthAccess,
  job: DepthJobRecord,
): Promise<DepthJobRecord> {
  const client = depthGateway(deps.gateway, access)
  const invocations = await cancelInvocations(client, access.caller, job.invocations, traceOf())
  const now = new Date()
  const store = await deps.depthDb.store()
  const updated = await store.updatePendingJob(
    access.scope,
    job.id,
    {
      status: 'cancelled',
      error: CANCELLED_ERROR,
      result: null,
      writeback: null,
      cancelRequestedAt: now,
      completedAt: now,
      invocations,
    },
    now,
  )
  if (updated) return updated
  const current = await store.findJob(access.scope, job.id)
  if (!current) accessFail('DEPTH_JOB_NOT_FOUND', '深度任务不存在或无权访问', 404, 'depth_job_not_found')
  if (current.status !== 'cancelled') {
    accessFail('DEPTH_JOB_NOT_CANCELLABLE', '深度任务已结束，无法取消', 409, 'job_not_cancellable')
  }
  return current
}
