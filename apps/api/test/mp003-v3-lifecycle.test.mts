import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { PlatformMediaClient } from '../src/mp-003-client.ts'
import {
  nextActionForLookup,
  type JobRequestV3,
  type LookupOutcomeV3,
  type MediaTransferSpecV3,
} from '../src/mp-003-contract.ts'
import { startMp003Simulator, type Mp003Simulator } from './support/mp-003-simulator.mts'
import {
  acceptedJob,
  audioM4a,
  callerOf,
  clientFor,
  concatCopy,
  mutable,
  storedExecution,
  transcodeJob,
  v2Timestamp,
} from './support/mp003-v3-fixtures.mts'

let simulator: Mp003Simulator

before(async () => {
  simulator = await startMp003Simulator()
})

after(async () => {
  await simulator?.close()
})

type V3Operation = 'media.audio-extract' | 'media.crop' | 'media.transcode' | 'media.concat'

function lookupOf(
  client: PlatformMediaClient,
  context: JobRequestV3['context'],
  idempotencyKey: string,
  operation: V3Operation,
): Promise<LookupOutcomeV3> {
  return client.lookupJob({
    contractVersion: '0.3.0',
    context,
    idempotencyKey,
    operation,
  })
}

function renewedTransferOf(request: { readonly transfer: MediaTransferSpecV3 }): MediaTransferSpecV3 {
  const expiries = ['2030-01-01T00:03:00Z', '2030-01-01T00:04:00Z']
  return {
    readGrants: request.transfer.readGrants.map((grant, index) => ({
      ...grant,
      expiresAt: expiries[index] ?? grant.expiresAt,
    })),
    writeGrant: { ...request.transfer.writeGrant, expiresAt: '2030-01-01T00:05:00Z' },
  }
}

test('v3 幂等重放与操作隔离', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const request = mutable(transcodeJob)
  request.context.namespace = 'wb:ic'
  request.context.traceId = 'trace-v3-idem'
  request.idempotencyKey = 'v3-idem-1'
  const executionId = await acceptedJob(ic, request)

  const relocated = mutable(request)
  relocated.context.traceId = 'trace-relocated'
  relocated.transfer.readGrants[0]!.url = 'https://synthetic.local/other-input'
  relocated.transfer.writeGrant.url = 'https://synthetic.local/other-output'
  relocated.transfer.writeGrant.expiresAt = '2029-12-31T00:00:00Z'
  assert.deepEqual(await ic.submitJob(relocated), { kind: 'accepted', executionId })

  const changed = mutable(request)
  changed.output.width = 1920
  assert.deepEqual(await ic.submitJob(changed), { kind: 'conflict', code: 'IDEMPOTENCY_CONFLICT' })

  const otherOperation = mutable(audioM4a)
  otherOperation.context.namespace = 'wb:ic'
  otherOperation.idempotencyKey = 'v3-idem-1'
  const otherId = await acceptedJob(ic, otherOperation)
  assert.notEqual(otherId, executionId)
})

test('v3 按键查单按操作隔离并区分未受理与故障', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const request = mutable(transcodeJob)
  request.context.namespace = 'wb:ic'
  request.context.traceId = 'trace-v3-lookup'
  request.idempotencyKey = 'v3-lookup-1'
  const executionId = await acceptedJob(ic, request)

  const found = await lookupOf(ic, request.context, request.idempotencyKey, 'media.transcode')
  assert.equal(found.kind, 'found')
  if (found.kind === 'found') {
    assert.equal(found.execution.executionId, executionId)
    assert.deepEqual(nextActionForLookup(found), { action: 'adopt', executionId })
  }

  const wrongOperation = await lookupOf(ic, request.context, request.idempotencyKey, 'media.concat')
  assert.deepEqual(wrongOperation, {
    kind: 'authoritative-not-accepted',
    status: 204,
    mayAutoResubmit: true,
  })
  assert.deepEqual(nextActionForLookup(wrongOperation), { action: 'resubmit-original-key' })

  const missing = await lookupOf(ic, request.context, 'v3-never-submitted-2', 'media.crop')
  assert.equal(missing.kind, 'authoritative-not-accepted')
  if (missing.kind === 'authoritative-not-accepted') assert.equal(missing.mayAutoResubmit, true)

  simulator.failNextLookup('503')
  const unavailable = await lookupOf(ic, request.context, request.idempotencyKey, 'media.transcode')
  assert.deepEqual(unavailable, { kind: 'unknown', mayAutoResubmit: false })
  assert.deepEqual(nextActionForLookup(unavailable), {
    action: 'manual-review',
    reason: 'timeout-or-unavailable',
  })

  simulator.failNextLookup('404')
  const notFound = await lookupOf(ic, request.context, request.idempotencyKey, 'media.transcode')
  assert.deepEqual(notFound, { kind: 'not-found', status: 404, mayAutoResubmit: false })
  assert.deepEqual(nextActionForLookup(notFound), { action: 'manual-review', reason: 'lookup-404' })
})

test('v3 拒绝非法请求与错误版本', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const invalid = mutable(transcodeJob)
  invalid.context.namespace = 'wb:ic'
  invalid.idempotencyKey = 'v3-invalid-width-1'
  invalid.output.width = 1279
  const rejected = await ic.submitJob(invalid)
  assert.equal(rejected.kind, 'rejected')
  if (rejected.kind === 'rejected') {
    assert.equal(rejected.status, 400)
    assert.equal(rejected.code, 'INVALID_REQUEST')
  }
  const wrongVersion = await ic.submitJob(v2Timestamp as unknown as JobRequestV3)
  assert.equal(wrongVersion.kind, 'rejected')
  if (wrongVersion.kind === 'rejected') {
    assert.equal(wrongVersion.status, 400)
    assert.equal(wrongVersion.code, 'UNSUPPORTED_CONTRACT_VERSION')
  }
})

test('v3 多源续签取最小到期并拒绝授权不匹配', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const request = mutable(concatCopy)
  request.context.namespace = 'wb:ic'
  request.idempotencyKey = 'v3-renew-1'
  const executionId = await acceptedJob(ic, request)
  const renewedTransfer = renewedTransferOf(request)

  const renewed = await ic.renewExecutionV3(
    executionId,
    { context: { ...request.context, traceId: 'trace-v3-renew' }, transfer: renewedTransfer },
    callerOf('wb:ic'),
    'tenant-1',
  )
  assert.deepEqual(renewed, {
    kind: 'renewed',
    authorizationExpiresAt: '2030-01-01T00:03:00Z',
  })

  const mismatchedTransfer = mutable(renewedTransfer)
  mismatchedTransfer.readGrants[1]!.sha256 = 'd'.repeat(64)
  const mismatched = await ic.renewExecutionV3(
    executionId,
    {
      context: { ...request.context, traceId: 'trace-v3-renew-bad' },
      transfer: mismatchedTransfer,
    },
    callerOf('wb:ic'),
    'tenant-1',
  )
  assert.equal(mismatched.kind, 'error')
  if (mismatched.kind === 'error') {
    assert.equal(mismatched.status, 409)
    assert.equal(mismatched.code, 'AUTHORIZATION_MISMATCH')
  }
})

test('v3 取消不发布半成品并释放计量且拒绝终态续签', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const request = mutable(concatCopy)
  request.context.namespace = 'wb:ic'
  request.idempotencyKey = 'v3-cancel-1'
  const executionId = await acceptedJob(ic, request)

  simulator.progress(executionId, 35)
  const cancelled = await ic.cancelExecutionV3(executionId, callerOf('wb:ic'), 'tenant-1')
  assert.deepEqual(cancelled, { kind: 'accepted' })
  const cancelledState = await ic.getExecutionV3(executionId, callerOf('wb:ic'), 'tenant-1')
  assert.equal(cancelledState.kind, 'found')
  if (cancelledState.kind === 'found') {
    assert.equal(cancelledState.execution.status, 'cancelled')
    assert.equal(cancelledState.execution.output, undefined)
  }
  const usageId = storedExecution(simulator, executionId).usageId
  const cancelledUsage = await ic.getUsageV3(usageId, callerOf('wb:ic'), 'tenant-1')
  assert.equal(cancelledUsage.kind, 'found')
  if (cancelledUsage.kind === 'found') {
    assert.equal(cancelledUsage.usage.state, 'released')
    assert.equal(cancelledUsage.usage.quantity, 0)
  }
  const terminalRenew = await ic.renewExecutionV3(
    executionId,
    { context: request.context, transfer: renewedTransferOf(request) },
    callerOf('wb:ic'),
    'tenant-1',
  )
  assert.equal(terminalRenew.kind, 'error')
  if (terminalRenew.kind === 'error') {
    assert.equal(terminalRenew.status, 409)
    assert.equal(terminalRenew.code, 'EXECUTION_TERMINAL')
  }
})

test('v3 磁盘满失败不发布半成品并释放计量', async () => {
  const ic = clientFor(simulator, 'wb:ic')
  const failingRequest = mutable(audioM4a)
  failingRequest.idempotencyKey = 'v3-disk-full-1'
  const failingId = await acceptedJob(ic, failingRequest)
  simulator.fail(failingId, 'DISK_FULL')
  const failedState = await ic.getExecutionV3(failingId, callerOf('wb:ic'), 'tenant-1')
  assert.equal(failedState.kind, 'found')
  if (failedState.kind === 'found') {
    assert.equal(failedState.execution.status, 'failed')
    assert.equal(failedState.execution.output, undefined)
    assert.equal(failedState.execution.error?.code, 'DISK_FULL')
  }
  const stored = storedExecution(simulator, failingId)
  assert.equal(stored.output, undefined)
  const failedUsage = await ic.getUsageV3(stored.usageId, callerOf('wb:ic'), 'tenant-1')
  assert.equal(failedUsage.kind, 'found')
  if (failedUsage.kind === 'found') {
    assert.equal(failedUsage.usage.state, 'released')
    assert.equal(failedUsage.usage.quantity, 0)
  }
})
