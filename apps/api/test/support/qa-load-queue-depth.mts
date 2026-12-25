import assert from 'node:assert/strict'
import { assertError } from './book-studio-http-assert.mts'
import { canvasPath } from './canvas-http-client.mts'
import type { DepthJobView } from './depth-http-fixture-data.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import { depthJobBody, postDepth, type CanvasFixture, type QaLoadFixtures } from './qa-load-fixtures.mts'
import type { LoadMetrics } from './qa-load-metrics.mts'
import { sleep } from './qa-load-queue-shared.mts'

async function canvasViewOf(env: QaLoadEnvironment, canvasId: string, ctx: FlowContext = env.ctx) {
  const response = await ctx.client.request(canvasPath(env.groups.ic, canvasId), {
    cookie: env.groups.ic.account.cookie,
  })
  assert.equal(response.status, 200, response.text.slice(0, 300))
  return (
    response.body as {
      canvas: {
        id: string
        version: number
        document: { nodes: unknown[]; edges: unknown[]; media: unknown[] }
      }
    }
  ).canvas
}

function depthJobOf(response: ApiResponse, status: number): DepthJobView {
  assert.equal(response.status, status, `深度响应异常: ${response.status} ${response.text.slice(0, 300)}`)
  const body = response.body as { status?: string; replayed?: boolean; job?: DepthJobView }
  assert.equal(body.status, 'ok')
  assert.ok(body.job, '深度响应缺少 job')
  return body.job
}

async function submitCancelDepth(
  env: QaLoadEnvironment,
  projectId: string,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
) {
  const opsBefore = env.simulator.operations.length
  const cancelCanvas = fixtures.canvases.cancel
  const cancelBody = depthJobBody(fixtures.baselineVideo, cancelCanvas, {
    idempotencyKey: 'qa-load-depth-cancel',
    profileKey: 'depth-async',
    frameCount: 3,
  })
  const cancelSubmit = await metrics.timed('queue.depth.submit', () =>
    postDepth(env.ctx, env.groups.ic, projectId, cancelBody),
  )
  const pendingCancel = depthJobOf(cancelSubmit, 202)
  assert.equal(pendingCancel.status, 'pending')
  const opsAfterCancelSubmit = env.simulator.operations.length
  assert.ok(opsAfterCancelSubmit > opsBefore, '取消队列任务应已提交到模拟供应商')
  return { opsBefore, cancelCanvas, pendingCancel }
}

type CancelContext = {
  opsBefore: number
  cancelCanvas: CanvasFixture
  pendingCancel: DepthJobView
}

async function cancelPendingDepth(
  env: QaLoadEnvironment,
  projectId: string,
  metrics: LoadMetrics,
  input: CancelContext,
) {
  const { cancelCanvas, pendingCancel, opsBefore } = input
  const cancelResponse = await metrics.timed('queue.depth.cancel', () =>
    postDepth(
      env.ctx,
      env.groups.ic,
      projectId,
      {},
      {
        suffix: `/${pendingCancel.id}/cancel`,
        method: 'POST',
      },
    ),
  )
  const cancelled = depthJobOf(cancelResponse, 202)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.result, null)
  assert.equal(cancelled.writeback, null)
  assert.equal(cancelled.videoAvailable, false)
  assert.deepEqual(cancelled.error, {
    code: 'DEPTH_CANCELLED',
    message: '深度任务已取消，未回写画布',
    reason: 'cancelled',
  })
  assert.equal(typeof cancelled.cancelRequestedAt, 'string')
  assert.equal(typeof cancelled.completedAt, 'string')
  assert.equal(cancelled.invocations[0]?.status, 'cancelled')
  assert.ok(env.simulator.operations.slice(opsBefore).some((op) => op.kind === 'cancel'))
  const cancelCanvasAfter = await canvasViewOf(env, cancelCanvas.id)
  assert.equal(cancelCanvasAfter.version, cancelCanvas.version)
  assert.equal(cancelCanvasAfter.document.nodes.length, 1)
  assert.equal(cancelCanvasAfter.document.edges.length, 0)
  assert.equal(cancelCanvasAfter.document.media.length, 1)
  const cancelVideo = await metrics.timed('queue.depth.videoRejected', () =>
    postDepth(
      env.ctx,
      env.groups.ic,
      projectId,
      {},
      {
        suffix: `/${cancelled.id}/video`,
        method: 'GET',
      },
    ),
  )
  assertError(cancelVideo, 409, 'DEPTH_JOB_NOT_SUCCEEDED')
  return { cancelled, cancelCanvasAfter, cancelVideo }
}

async function reconcileCancelledDepth(
  env: QaLoadEnvironment,
  projectId: string,
  cancelled: DepthJobView,
  metrics: LoadMetrics,
) {
  const opsBeforeCancelReconcile = env.simulator.operations.length
  const cancelReconcile = await metrics.timed('queue.depth.reconcile', () =>
    postDepth(
      env.ctx,
      env.groups.ic,
      projectId,
      {},
      {
        suffix: `/${cancelled.id}/reconcile`,
        method: 'POST',
      },
    ),
  )
  const reconciledCancel = depthJobOf(cancelReconcile, 200)
  assert.equal(reconciledCancel.status, 'cancelled')
  assert.equal(env.simulator.operations.length, opsBeforeCancelReconcile, '已取消任务不应再调用供应商')
  const cancelReplay = await metrics.timed('queue.depth.cancelReplay', () =>
    postDepth(
      env.ctx,
      env.groups.ic,
      projectId,
      {},
      {
        suffix: `/${cancelled.id}/cancel`,
        method: 'POST',
      },
    ),
  )
  assert.equal(cancelReplay.status, 200, cancelReplay.text.slice(0, 200))
  assert.equal((cancelReplay.body as { replayed?: boolean }).replayed, true)
  assert.equal(depthJobOf(cancelReplay, 200).status, 'cancelled')
  assert.equal(env.simulator.operations.length, opsBeforeCancelReconcile)
}

async function runDepthCancelScenario(
  env: QaLoadEnvironment,
  projectId: string,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
) {
  const submitted = await submitCancelDepth(env, projectId, fixtures, metrics)
  const cancelledState = await cancelPendingDepth(env, projectId, metrics, submitted)
  await reconcileCancelledDepth(env, projectId, cancelledState.cancelled, metrics)
  return {
    pendingCancel: submitted.pendingCancel,
    cancelled: cancelledState.cancelled,
    cancelCanvasAfter: cancelledState.cancelCanvasAfter,
    cancelVideo: cancelledState.cancelVideo,
  }
}

async function submitTimeoutDepth(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  projectId: string,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
) {
  const timeoutCanvas = fixtures.canvases.timeout
  const timeoutBody = depthJobBody(fixtures.baselineVideo, timeoutCanvas, {
    idempotencyKey: 'qa-load-depth-timeout',
    profileKey: 'depth-async',
    frameCount: 3,
  })
  const timeoutSubmit = await metrics.timed('queue.depth.submit', () =>
    postDepth(qctx, env.groups.ic, projectId, timeoutBody),
  )
  const pendingTimeout = depthJobOf(timeoutSubmit, 202)
  assert.equal(pendingTimeout.status, 'pending')
  assert.ok(env.simulator.operations.some((op) => op.kind === 'submit'))
  return { timeoutCanvas, pendingTimeout }
}

async function reconcileTimeoutDepth(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  projectId: string,
  input: { timeoutCanvas: CanvasFixture; pendingTimeout: DepthJobView },
  metrics: LoadMetrics,
): Promise<DepthJobView> {
  await sleep(700)
  const timeoutReconcile = await metrics.timed('queue.depth.reconcile', () =>
    postDepth(
      qctx,
      env.groups.ic,
      projectId,
      {},
      {
        suffix: `/${input.pendingTimeout.id}/reconcile`,
        method: 'POST',
      },
    ),
  )
  const timedOut = depthJobOf(timeoutReconcile, 200)
  assert.equal(timedOut.status, 'timed_out')
  assert.equal(timedOut.result, null)
  assert.equal(timedOut.writeback, null)
  assert.equal(timedOut.videoAvailable, false)
  assert.deepEqual(timedOut.error, {
    code: 'DEPTH_JOB_TIMEOUT',
    message: '深度任务超时，未回写画布',
    reason: 'deadline_exceeded',
    status: 504,
  })
  assert.equal(typeof timedOut.completedAt, 'string')
  assert.equal(timedOut.invocations[0]?.status, 'cancelled')
  assert.ok(env.simulator.operations.some((op) => op.kind === 'cancel'))
  return timedOut
}

async function verifyTimeoutDepthEffects(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  projectId: string,
  input: { timeoutCanvas: CanvasFixture; timedOut: DepthJobView },
) {
  const { timeoutCanvas, timedOut } = input
  const timeoutCanvasAfter = await canvasViewOf(env, timeoutCanvas.id)
  assert.equal(timeoutCanvasAfter.version, timeoutCanvas.version)
  assert.equal(timeoutCanvasAfter.document.nodes.length, 1)
  assert.equal(timeoutCanvasAfter.document.edges.length, 0)
  assert.equal(timeoutCanvasAfter.document.media.length, 1)
  const timeoutVideo = await postDepth(
    qctx,
    env.groups.ic,
    projectId,
    {},
    {
      suffix: `/${timedOut.id}/video`,
      method: 'GET',
    },
  )
  assertError(timeoutVideo, 409, 'DEPTH_JOB_NOT_SUCCEEDED')
  const opsBeforeTimeoutAgain = env.simulator.operations.length
  const timeoutAgain = depthJobOf(
    await postDepth(
      qctx,
      env.groups.ic,
      projectId,
      {},
      {
        suffix: `/${timedOut.id}/reconcile`,
        method: 'POST',
      },
    ),
    200,
  )
  assert.equal(timeoutAgain.status, 'timed_out')
  assert.deepEqual(timeoutAgain.error, timedOut.error)
  assert.equal(env.simulator.operations.length, opsBeforeTimeoutAgain)
  return { timedOut, timeoutCanvasAfter, timeoutVideo }
}

async function runDepthTimeoutScenario(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  projectId: string,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
) {
  const submitted = await submitTimeoutDepth(env, qctx, projectId, fixtures, metrics)
  const timedOut = await reconcileTimeoutDepth(env, qctx, projectId, submitted, metrics)
  const settled = await verifyTimeoutDepthEffects(env, qctx, projectId, {
    timeoutCanvas: submitted.timeoutCanvas,
    timedOut,
  })
  return { ...settled, pendingTimeout: submitted.pendingTimeout }
}

async function listDepthJobs(qctx: FlowContext, env: QaLoadEnvironment, projectId: string) {
  const listResponse = await postDepth(qctx, env.groups.ic, projectId, {}, { method: 'GET' })
  assert.equal(listResponse.status, 200, listResponse.text.slice(0, 200))
  const listed = (listResponse.body as { jobs?: DepthJobView[] }).jobs
  assert.ok(Array.isArray(listed))
  assert.equal(
    listed.some((job) => job.status === 'pending' || job.status === 'running'),
    false,
  )
  return listed
}

export async function runDepthQueueScenario(
  env: QaLoadEnvironment,
  qctx: FlowContext,
  fixtures: QaLoadFixtures,
  metrics: LoadMetrics,
): Promise<Record<string, unknown>> {
  const projectId = fixtures.projectIc.id
  const opsBefore = env.simulator.operations.length
  const cancel = await runDepthCancelScenario(env, projectId, fixtures, metrics)
  const timeout = await runDepthTimeoutScenario(env, qctx, projectId, fixtures, metrics)
  const cancelOps = env.simulator.operations.slice(opsBefore).filter((op) => op.kind === 'cancel')
  const listed = await listDepthJobs(qctx, env, projectId)
  const listedCancel = listed.find((job) => job.id === cancel.pendingCancel.id)
  const listedTimeout = listed.find((job) => job.id === timeout.timedOut.id)
  assert.equal(listedCancel?.status, 'cancelled')
  assert.equal(listedTimeout?.status, 'timed_out')
  assert.equal(listedCancel?.writeback, null)
  assert.equal(listedTimeout?.writeback, null)
  assert.equal(listedCancel?.videoAvailable, false)
  assert.equal(listedTimeout?.videoAvailable, false)
  return {
    cancel: {
      jobId: cancel.cancelled.id,
      status: cancel.cancelled.status,
      error: cancel.cancelled.error,
      invocations: cancel.cancelled.invocations.map((entry) => entry.status),
      canvasVersion: cancel.cancelCanvasAfter.version,
      canvasNodes: cancel.cancelCanvasAfter.document.nodes.length,
      videoDownloadStatus: cancel.cancelVideo.status,
      reconcileIdempotent: true,
      replayReplayed: true,
      cancelOperations: cancelOps.length,
    },
    timeout: {
      jobId: timeout.timedOut.id,
      status: timeout.timedOut.status,
      error: timeout.timedOut.error,
      invocations: timeout.timedOut.invocations.map((entry) => entry.status),
      canvasVersion: timeout.timeoutCanvasAfter.version,
      videoDownloadStatus: timeout.timeoutVideo.status,
      reconcileIdempotent: true,
      cancelOperations: cancelOps.length,
    },
    list: {
      total: listed.length,
      pendingOrRunning: 0,
      cancelStatus: listedCancel?.status,
      timeoutStatus: listedTimeout?.status,
    },
    simulatorOperations: {
      before: opsBefore,
      after: env.simulator.operations.length,
      cancelCount: cancelOps.length,
    },
  }
}
