import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import { seedRejectionModels } from './support/mp-005-test-fixtures.mts'
import {
  assertApiError,
  assertNoInternalLeak,
  invocationOf,
  submitBody,
  submitResultOf,
  type SubmitBody,
} from './support/mp-005-test-support.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string

function submit(body: SubmitBody) {
  return harness.api(sc, '/invocations', { method: 'POST', body })
}

function getInvocation(invocationId: string) {
  return harness.api(sc, `/invocations/${invocationId}`)
}

function cancelInvocation(invocationId: string, body: unknown = {}) {
  return harness.api(sc, `/invocations/${invocationId}/cancel`, { method: 'POST', body })
}

const UNKNOWN_ID = '00000000-0000-4000-8000-0000000000aa'

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedRejectionModels(harness.simulator, ns)
})

after(async () => {
  await harness.close()
})

test('MP-005 限流拒绝超限提交但同幂等键重放仍返回原调用', async () => {
  const acceptedBody = submitBody('rate-1', {
    profileKey: 'rate-limited',
    parameters: { prompt: '限流请求' },
  })
  const accepted = submitResultOf(await submit(acceptedBody), 202)
  assert.equal(accepted.replayed, false)
  assert.equal(accepted.invocation.status, 'succeeded')
  const operationsBefore = harness.simulator.operations.length
  const rejected = await submit(
    submitBody('rate-2', {
      profileKey: 'rate-limited',
      parameters: { prompt: '超限请求' },
    }),
  )
  assertApiError(rejected, 429, 'MODEL_RATE_LIMITED', '模型调用过于频繁，请稍后重试')
  assertNoInternalLeak(rejected, ns)
  assert.equal(harness.simulator.operations.length, operationsBefore)
  const replay = submitResultOf(await submit(acceptedBody), 200)
  assert.equal(replay.replayed, true)
  assert.equal(replay.invocation.invocationId, accepted.invocation.invocationId)
  assert.equal(replay.invocation.status, 'succeeded')
  assert.equal(harness.simulator.operations.length, operationsBefore)
})

test('MP-005 异步任务可取消且重复取消幂等，取消后查单不触达供应商', async () => {
  const pending = invocationOf(
    await submit(
      submitBody('cancel-active-1', {
        profileKey: 'job-cancel',
        parameters: { prompt: '取消请求' },
      }),
    ),
    202,
  )
  assert.equal(pending.status, 'pending')
  assert.equal(pending.cancelRequested, false)
  const cancelledResponse = await cancelInvocation(pending.invocationId)
  const cancelled = invocationOf(cancelledResponse, 202)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.cancelRequested, true)
  assert.equal(cancelled.output, null)
  assert.equal(cancelled.usage, null)
  assert.ok(cancelled.completedAt)
  assert.equal(cancelled.invocationId, pending.invocationId)
  const operation = harness.simulator.operations.at(-1)
  assert.equal(operation?.kind, 'cancel')
  assert.equal(operation?.invocationId, pending.invocationId)
  assert.equal(operation?.outcome, 'cancelled')
  assertNoInternalLeak(cancelledResponse, ns)
  const operationsAfter = harness.simulator.operations.length
  const repeated = invocationOf(await cancelInvocation(pending.invocationId), 202)
  assert.equal(repeated.status, 'cancelled')
  assert.equal(repeated.cancelRequested, true)
  const lookedUp = invocationOf(await getInvocation(pending.invocationId), 200)
  assert.equal(lookedUp.status, 'cancelled')
  assert.equal(lookedUp.cancelRequested, true)
  assert.equal(harness.simulator.operations.length, operationsAfter)
})

test('MP-005 不支持取消的任务与已完成任务取消被拒绝且状态不变', async () => {
  const noCancel = invocationOf(
    await submit(
      submitBody('nocancel-1', {
        profileKey: 'job-nocancel',
        parameters: { prompt: '不可取消' },
      }),
    ),
    202,
  )
  assert.equal(noCancel.status, 'pending')
  const sync = invocationOf(
    await submit(
      submitBody('sync-cancel-1', {
        profileKey: 'chat-valid',
        parameters: { prompt: '同步完成' },
      }),
    ),
    202,
  )
  assert.equal(sync.status, 'succeeded')
  const operationsBefore = harness.simulator.operations.length
  assertApiError(
    await cancelInvocation(noCancel.invocationId),
    409,
    'MODEL_CANCEL_UNSUPPORTED',
    '供应商不支持取消',
  )
  assertApiError(
    await cancelInvocation(sync.invocationId),
    409,
    'MODEL_INVOCATION_NOT_CANCELLABLE',
    '模型调用不可取消',
  )
  assert.equal(harness.simulator.operations.length, operationsBefore)
  assert.equal(harness.simulator.invocation(ns, noCancel.invocationId)?.status, 'pending')
  assert.equal(harness.simulator.invocation(ns, sync.invocationId)?.status, 'succeeded')
})

test('MP-005 查询不存在的调用返回 404 且不泄露内部信息', async () => {
  const response = await getInvocation(UNKNOWN_ID)
  assertApiError(response, 404, 'MODEL_INVOCATION_NOT_FOUND', '模型调用不存在')
})
