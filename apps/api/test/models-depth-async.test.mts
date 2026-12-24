import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { ApiResponse } from './support/identity-http-client.mts'
import {
  DEPTH_OWNER_DIGEST,
  DEPTH_OWNER_VERSION,
  DEPTH_USAGE,
  assertApiError,
  assertDepthSubmitRecord,
  assertNoInternalLeak,
  assertReplayMatches,
  depthBody,
  depthResponseOf,
  expectedDepthOutput,
  postDepth,
  startDepthFixture,
  type DepthFixture,
} from './support/mp-005-depth-flow.mts'
import { invocationOf, type InvocationView } from './support/mp-005-test-support.mts'

let fx: DepthFixture

const OWNER_SAMPLE = {
  assetVersionId: DEPTH_OWNER_VERSION,
  digest: DEPTH_OWNER_DIGEST,
  mediaType: 'video/mp4',
}

function cancelInvocation(invocationId: string): Promise<ApiResponse> {
  return fx.harness.api(fx.sc, `/invocations/${invocationId}/cancel`, {
    method: 'POST',
    body: {},
  })
}

async function getInvocation(invocationId: string, status: number): Promise<InvocationView> {
  return invocationOf(await fx.harness.api(fx.sc, `/invocations/${invocationId}`), status)
}

before(async () => {
  fx = await startDepthFixture()
})

after(async () => {
  await fx?.close()
})

test('MP-005-D 异步深度待查回片后校验连续帧并返回映射结果', async () => {
  const body = depthBody('depth-async-1', {
    profileKey: 'depth-async',
    frameCount: 2,
    frameIntervalMs: 250,
  })
  const submitted = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 202)
  assert.equal(submitted.replayed, false)
  assert.equal(submitted.depth, null)
  assert.equal(submitted.invocation.status, 'pending')
  assert.equal(submitted.invocation.output, null)
  assert.equal(submitted.invocation.usage, null)
  assert.equal(submitted.invocation.error, null)
  assert.equal(submitted.invocation.completedAt, null)
  assert.ok(submitted.invocation.providerRequestId)
  const invocationId = submitted.invocation.invocationId
  const operationsAfterSubmit = fx.harness.simulator.operations.length
  const lookedUp = await getInvocation(invocationId, 200)
  const expected = expectedDepthOutput(OWNER_SAMPLE, 2, 250)
  assert.equal(lookedUp.status, 'succeeded')
  assert.deepEqual(lookedUp.output, expected)
  assert.deepEqual(lookedUp.usage, DEPTH_USAGE)
  assert.equal(lookedUp.error, null)
  assert.equal(lookedUp.stream, null)
  assert.ok(lookedUp.completedAt)
  assert.equal(fx.harness.simulator.operations.length, operationsAfterSubmit + 1)
  const operation = fx.harness.simulator.operations.at(-1)
  assert.equal(operation?.kind, 'lookup')
  assert.equal(operation?.outcome, 'succeeded')
  const records = fx.harness.simulator.requests.slice(-2)
  assertDepthSubmitRecord(records[0], {
    profileKey: 'depth-async',
    parameters: {},
    sample: OWNER_SAMPLE,
    frameCount: 2,
    frameIntervalMs: 250,
  })
  assert.equal(records[1]?.method, 'GET')
  assert.equal(records[1]?.path, `/v1/models/invocations/${invocationId}`)
  const again = await getInvocation(invocationId, 200)
  assert.deepEqual(again.output, expected)
  assert.equal(fx.harness.simulator.operations.length, operationsAfterSubmit + 1)
})

test('MP-005-D 异步深度待查请求幂等重放且换参返回冲突', async () => {
  const body = depthBody('depth-async-idem-1', { profileKey: 'depth-async' })
  const first = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 202)
  assert.equal(first.invocation.status, 'pending')
  const operationsBefore = fx.harness.simulator.operations.length
  const replay = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 200)
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assertReplayMatches(first, replay)
  const conflict = await postDepth(fx, fx.projectA.id, { ...body, frameCount: 4 })
  assertApiError(conflict, 409, 'MODEL_IDEMPOTENCY_CONFLICT', '幂等键对应不同请求')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
})

test('MP-005-D 异步深度仅返回视频描述时查单阻断且不回传描述', async () => {
  const body = depthBody('depth-async-text-1', { profileKey: 'depth-async-text' })
  const submitted = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 202)
  assert.equal(submitted.invocation.status, 'pending')
  assert.equal(submitted.depth, null)
  const operationsBefore = fx.harness.simulator.operations.length
  const response = await fx.harness.api(fx.sc, `/invocations/${submitted.invocation.invocationId}`)
  const invocation = invocationOf(response, 200)
  assert.equal(invocation.status, 'failed')
  assert.equal(invocation.error?.code, 'MODEL_DEPTH_FRAMES_INVALID')
  assert.equal(invocation.error?.retryable, false)
  assert.equal(invocation.output, null)
  assert.deepEqual(invocation.usage, DEPTH_USAGE)
  assert.ok(invocation.completedAt)
  assert.ok(!response.text.includes('普通视频描述'))
  assert.ok(!response.text.includes('"text"'))
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
  assert.equal(fx.harness.simulator.operations.at(-1)?.outcome, 'failed')
  const again = await getInvocation(submitted.invocation.invocationId, 200)
  assert.equal(again.status, 'failed')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore + 1)
})

test('MP-005-D 异步深度取消返回回执，重复取消幂等且取消后不触达供应商', async () => {
  const body = depthBody('depth-async-cancel-1', { profileKey: 'depth-async' })
  const pending = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 202)
  const invocationId = pending.invocation.invocationId
  const response = await cancelInvocation(invocationId)
  assert.equal(response.status, 202, response.text)
  const result = response.body as { status: string; invocation: InvocationView }
  assert.equal(result.status, 'ok')
  const cancelled = result.invocation
  assert.equal(cancelled.invocationId, invocationId)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.cancelRequested, true)
  assert.equal(cancelled.output, null)
  assert.equal(cancelled.usage, null)
  assert.equal(cancelled.error, null)
  assert.equal(cancelled.stream, null)
  assert.ok(cancelled.providerRequestId)
  assert.ok(cancelled.completedAt)
  assert.equal('depth' in result, false)
  assert.equal(fx.harness.simulator.operations.at(-1)?.kind, 'cancel')
  assert.equal(fx.harness.simulator.operations.at(-1)?.outcome, 'cancelled')
  const cancelRecord = fx.harness.simulator.requests.at(-1)
  assert.equal(cancelRecord?.method, 'POST')
  assert.equal(cancelRecord?.path, `/v1/models/invocations/${invocationId}/cancel`)
  assertNoInternalLeak(response, fx.ns)
  const operationsAfterCancel = fx.harness.simulator.operations.length
  const repeated = await cancelInvocation(invocationId)
  assert.equal(repeated.status, 202)
  assert.equal((repeated.body as { invocation: InvocationView }).invocation.status, 'cancelled')
  assert.equal(fx.harness.simulator.operations.length, operationsAfterCancel)
  const lookedUp = await getInvocation(invocationId, 200)
  assert.equal(lookedUp.status, 'cancelled')
  assert.equal(lookedUp.cancelRequested, true)
  assert.equal(fx.harness.simulator.operations.length, operationsAfterCancel)
})

test('MP-005-D 不支持取消的异步深度返回 409 且状态保持不变', async () => {
  const body = depthBody('depth-async-nocancel-1', { profileKey: 'depth-nocancel' })
  const pending = depthResponseOf(await postDepth(fx, fx.projectA.id, body), 202)
  assert.equal(pending.invocation.status, 'pending')
  const operationsBefore = fx.harness.simulator.operations.length
  const response = await cancelInvocation(pending.invocation.invocationId)
  assertApiError(response, 409, 'MODEL_CANCEL_UNSUPPORTED', '供应商不支持取消')
  assert.equal(fx.harness.simulator.operations.length, operationsBefore)
  assert.equal(fx.harness.simulator.invocation(fx.ns, pending.invocation.invocationId)?.status, 'pending')
})
