import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import type { UploadedAsset } from './assets-http-flow.mts'
import {
  frameOf,
  referenceOf,
  type RemakeFrameView,
  type RemakeHarness,
  type RemakeReferenceView,
  type RemakeScenario,
} from './remake-http-harness.mts'
import { frameOutput } from './remake-http-flow-helpers.mts'
import { waitFor } from './worker-process.mts'

type WaitFrameInput = {
  readonly h: RemakeHarness
  readonly sc: RemakeScenario
  readonly reference: RemakeReferenceView
  readonly frameId: string
  readonly predicate: (frame: RemakeFrameView) => boolean
  readonly label: string
}

async function waitRemakeFrame(input: WaitFrameInput): Promise<RemakeFrameView> {
  const { h, sc, reference, frameId, predicate, label } = input
  return waitFor(
    async () => {
      const response = await h.getFrame(sc, reference.id, frameId)
      const frame = frameOf(response, 200)
      return predicate(frame) ? frame : undefined
    },
    { label, timeoutMs: 20_000 },
  )
}

async function taskEvents(
  h: RemakeHarness,
  sc: RemakeScenario,
  taskId: string,
): Promise<Array<{ type: string; payload: Record<string, unknown> }>> {
  const path = `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/projects/${sc.project.id}/tasks/${encodeURIComponent(taskId)}/events`
  const response = await createApiClient(h.base).request(path, {
    cookie: sc.group.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  return (response.body as { events: Array<{ type: string; payload: Record<string, unknown> }> }).events
}

async function createRemakeFrame(
  h: RemakeHarness,
  sc: RemakeScenario,
  reference: RemakeReferenceView,
  requestKey: string,
): Promise<RemakeFrameView> {
  const created = await h.createFrame(sc, reference.id, {
    timeSeconds: '1/3',
    requestKey,
  })
  assert.equal(created.status, 201, created.text)
  const pending = frameOf(created, 201)
  assert.equal(pending.status, 'pending')
  assert.ok(pending.executionId)
  return pending
}

function assertReadyBasis(frame: RemakeFrameView, uploaded: UploadedAsset): void {
  assert.equal(frame.taskStatus, 'succeeded')
  assert.equal(frame.error, null)
  assert.ok(frame.verifiedAt)
  assert.ok(frame.basis)
  const basis = frame.basis!
  assert.equal(basis.sourceVersionId, uploaded.version.versionId)
  assert.equal(basis.sourceSha256, uploaded.sha256)
  assert.equal(basis.requestedSeconds, '1/3')
  assert.equal(basis.actualSeconds, '1/3')
  assert.equal(basis.output.contentType, 'image/png')
  assert.match(basis.output.objectVersion, /^av_/u)
  assert.equal(basis.output.width, 1920)
  assert.equal(basis.output.height, 1080)
}

type RemakeCaseInput = {
  readonly h: RemakeHarness
  readonly sc: RemakeScenario
  readonly reference: RemakeReferenceView
}

async function assertRemakeReady(input: RemakeCaseInput, uploaded: UploadedAsset): Promise<void> {
  const { h, sc, reference } = input
  const pending = await createRemakeFrame(h, sc, reference, 'worker-ready-frame')
  h.simulator.complete(pending.executionId!)
  const ready = await waitRemakeFrame({
    h,
    sc,
    reference,
    frameId: pending.id,
    predicate: (frame) => frame.status === 'ready',
    label: 'Worker 同步复刻依据',
  })
  assertEqualExecution(ready, pending)
  assertReadyBasis(ready, uploaded)
  const events = await taskEvents(h, sc, pending.taskId)
  assert.equal(events.filter((event) => event.type === 'remake.output_verified').length, 1)
  assert.equal(events.filter((event) => event.type === 'task.terminal').length, 1)
  assert.equal(
    events.some((event) => event.type === 'task.submitted'),
    true,
  )
}

function assertEqualExecution(ready: RemakeFrameView, pending: RemakeFrameView): void {
  assert.equal(ready.executionId, pending.executionId)
}

async function assertRemakeRejectedOutput(input: RemakeCaseInput, uploaded: UploadedAsset): Promise<void> {
  const { h, sc, reference } = input
  const badPending = await createRemakeFrame(h, sc, reference, 'worker-bad-frame')
  h.simulator.complete(
    badPending.executionId!,
    frameOutput(badPending, uploaded.version.versionId, { width: 1280, height: 720 }),
  )
  const rejected = await waitRemakeFrame({
    h,
    sc,
    reference,
    frameId: badPending.id,
    predicate: (frame) => frame.status === 'rejected',
    label: 'Worker 拒绝异常复刻输出',
  })
  assert.equal(rejected.taskStatus, 'succeeded')
  assert.equal(rejected.basis, null)
  assert.equal(rejected.error?.code, 'REMAKE_FRAME_OUTPUT_INVALID')
  assert.equal(rejected.error?.reason, 'output_dimensions_mismatch')
  assert.equal(rejected.verifiedAt, null)
  const badEvents = await taskEvents(h, sc, badPending.taskId)
  assert.equal(
    badEvents.some((event) => event.type === 'remake.output_verified'),
    false,
  )
}

async function assertRemakeFailedExecution(input: RemakeCaseInput): Promise<void> {
  const { h, sc, reference } = input
  const failedPending = await createRemakeFrame(h, sc, reference, 'worker-failed-frame')
  h.simulator.fail(failedPending.executionId!, 'INVALID_MEDIA', false)
  const failed = await waitRemakeFrame({
    h,
    sc,
    reference,
    frameId: failedPending.id,
    predicate: (frame) => frame.status === 'rejected',
    label: 'Worker 同步复刻失败',
  })
  assert.equal(failed.taskStatus, 'failed')
  assert.equal(failed.basis, null)
  assert.equal(failed.error?.code, 'REMAKE_FRAME_TASK_FAILED')
  assert.equal(failed.error?.reason, 'failed')
}

export async function runRemakeWorkerFlow(h: RemakeHarness): Promise<void> {
  const sc = await h.scenario('worker-media', 'ic')
  const uploaded = await h.uploadVideo(sc, { seed: 95 })
  const imported = await h.importReference(sc, {
    assetId: uploaded.asset.id,
    versionId: uploaded.version.versionId,
  })
  const reference = referenceOf(imported, 201)
  const worker = await h.startWorker()
  try {
    const input: RemakeCaseInput = { h, sc, reference }
    await assertRemakeReady(input, uploaded)
    await assertRemakeRejectedOutput(input, uploaded)
    await assertRemakeFailedExecution(input)
  } finally {
    await h.stopWorker(worker)
  }
}
