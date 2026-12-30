import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import type { PinnedModelInput } from '../src/mp-005-contract.ts'
import {
  bindJmDevice,
  discoverJmDevice,
  type JmDeviceOrder,
  type JmDeviceReceipt,
} from '../src/jm/execution-capability.ts'

const origin = { ownerNamespace: 'ns_demo', actorId: 'actor', projectId: 'project' }

test('未配置时不提供用户设备能力', () => {
  assert.equal(discoverJmDevice(origin), null)
})

const device = { kind: 'user-device' as const, deviceId: 'local', origin, supportsCancel: false as const }

test('自有设备按原授权发现，不从受管节点名称推断，不越权', () => {
  assert.deepEqual(discoverJmDevice(origin, device), device)
  assert.equal(discoverJmDevice(origin, { kind: 'managed', profileKey: 'local' }), null)
  for (const field of ['actorId', 'projectId', 'ownerNamespace']) {
    assert.equal(discoverJmDevice({ ...origin, [field]: 'other' }, device), null)
  }
})

const order = {
  origin,
  taskId: 'task',
  deviceId: 'local',
  attemptId: 'attempt',
  budgetRequestKey: 'budget',
  modelIdempotencyKey: 'original',
  requestDigest: 'digest',
}
const input = {
  purpose: 'video.generate',
  profileKey: 'video',
  expectedModel: { modelId: 'sample', configVersion: 1 },
  idempotencyKey: 'original',
  parameters: { durationSec: 6 },
  input: { generation: { kind: 'video' } },
}

test('断线重开和同键重放只查原单，返回原产物与同一用量', async () => {
  const offline = offlineDevice()
  const session = bindJmDevice(device, order, offline, 'submit')
  assert.ok(session?.submit)
  await assert.rejects(session.submit(input), /offline/u)
  const reopened = bindJmDevice(device, structuredClone(order), offline, 'recover')
  assert.ok(reopened)
  assert.equal((await reopened.lookup()).status, 'unknown')
  offline.complete()
  const result = await reopened.lookup()
  assert.equal(result.output?.artifacts[0]?.platformVersionId, 'version-1')
  assert.equal(result.usageId, 'usage-1')
  assert.deepEqual(await session.submit(input), result)
  assert.deepEqual(offline.effects, { accepted: 1, charged: 1 })
})

function offlineDevice(connection: 'connected' | 'lost' = 'lost') {
  const effects = { accepted: 0, charged: 0 }
  let payload: PinnedModelInput | undefined
  let stored: JmDeviceOrder | undefined
  let receipt: JmDeviceReceipt = {
    invocationId: 'invocation-1',
    status: 'unknown',
    usageId: null,
    output: null,
  }
  async function lookup(key: JmDeviceOrder) {
    if (!isDeepStrictEqual(key, stored)) throw new Error('JM_DEVICE_ORDER_CONFLICT')
    return receipt
  }
  return {
    effects,
    deviceId: 'local',
    lookup,
    async submit(key: JmDeviceOrder, request: PinnedModelInput) {
      if (stored) {
        if (!isDeepStrictEqual(request, payload)) throw new Error('JM_DEVICE_ORDER_CONFLICT')
        return lookup(key)
      }
      payload = structuredClone(request)
      stored = structuredClone(key)
      effects.accepted++
      if (connection === 'lost') throw new Error('offline')
      receipt = { ...receipt, status: 'running' }
      return receipt
    },
    async cancel(key: JmDeviceOrder) {
      await lookup(key)
      receipt = { ...receipt, status: 'cancelled' }
      return receipt
    },
    complete() {
      effects.charged++
      receipt = {
        ...receipt,
        status: 'succeeded',
        usageId: 'usage-1',
        output: {
          kind: 'video',
          artifacts: [
            {
              index: 0,
              platformVersionId: 'version-1',
              digest: 'a'.repeat(64),
              mediaType: 'video/mp4',
              byteSize: 300,
              width: 720,
              height: 1280,
              durationMs: 6000,
            },
          ],
        },
      }
    },
  }
}

test('无取消能力时不伪造成功，支持取消时按原单取消且不计费', async () => {
  const offline = offlineDevice()
  const session = bindJmDevice(device, order, offline, 'submit')
  assert.ok(session?.submit)
  await assert.rejects(session.submit(input), /offline/u)
  assert.equal(session.cancel, null)
  assert.equal((await session.lookup()).status, 'unknown')
  const cancellable = bindJmDevice({ ...device, supportsCancel: true }, order, offline, 'submit')
  assert.ok(cancellable?.cancel)
  assert.equal((await cancellable.cancel()).status, 'cancelled')
  assert.equal((await session.lookup()).status, 'cancelled')
  assert.deepEqual(offline.effects, { accepted: 1, charged: 0 })
})

test('拒绝错绑设备、越权任务及变更的原单键，不触发受理', async () => {
  const offline = offlineDevice()
  assert.equal(bindJmDevice(device, { ...order, deviceId: 'other' }, offline, 'submit'), null)
  assert.equal(bindJmDevice(device, order, { ...offline, deviceId: 'other' }, 'submit'), null)
  assert.equal(
    bindJmDevice(device, { ...order, origin: { ...origin, actorId: 'other' } }, offline, 'submit'),
    null,
  )
  const session = bindJmDevice(device, order, offline, 'submit')
  assert.ok(session?.submit)
  await assert.rejects(session.submit({ ...input, idempotencyKey: 'other' }), /JM_DEVICE_ORDER_CONFLICT/u)
  assert.deepEqual(offline.effects, { accepted: 0, charged: 0 })
})

test('同键改参冲突，恢复通道只有查回与可选取消，不可重新送单', async () => {
  const offline = offlineDevice()
  const session = bindJmDevice(device, order, offline, 'submit')
  assert.ok(session?.submit)
  await assert.rejects(session.submit(input), /offline/u)
  await assert.rejects(session.submit({ ...input, parameters: { durationSec: 8 } }), /CONFLICT/u)
  const recovery = bindJmDevice(device, order, offline, 'recover')
  assert.ok(recovery)
  assert.equal(recovery.submit, null)
  assert.equal((await recovery.lookup()).status, 'unknown')
  assert.equal(offline.effects.accepted, 1)
})

test('正常提交返回任务号，同键并发重放不重复受理，其他任务不能认领原单', async () => {
  const offline = offlineDevice('connected')
  const session = bindJmDevice(device, order, offline, 'submit')
  assert.ok(session?.submit)
  const receipts = await Promise.all([session.submit(input), session.submit(input)])
  assert.deepEqual(
    receipts.map((receipt) => receipt.invocationId),
    ['invocation-1', 'invocation-1'],
  )
  assert.equal((await session.lookup()).status, 'running')
  const other = bindJmDevice(device, { ...order, taskId: 'other' }, offline, 'recover')
  assert.ok(other)
  await assert.rejects(other.lookup(), /JM_DEVICE_ORDER_CONFLICT/u)
  assert.deepEqual(offline.effects, { accepted: 1, charged: 0 })
})
