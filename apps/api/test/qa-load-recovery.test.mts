import assert from 'node:assert/strict'
import { verify } from 'node:crypto'
import test from 'node:test'
import { createReaper } from './support/qa-load-reaper.mts'
import {
  assertRescheduled,
  assertReleased,
  assertImmediateReclaim,
  assertBatchRemoval,
} from './support/qa-load-recovery.mts'

const queued = {
  executionId: 'v1',
  executionStatus: 'queued',
  status: 'queued',
  startedAt: null,
  reservedMemoryBytes: 0,
  reservedTempDiskBytes: 0,
}
const active = {
  ...queued,
  executionStatus: 'running',
  status: 'active',
  startedAt: '2026-01-01T00:00:00Z',
  reservedMemoryBytes: 1,
  reservedTempDiskBytes: 2,
}

test('取消释放容量后必须由原排队项取得内存和临时盘', () => {
  assertRescheduled(queued, active)
  for (const invalid of [
    queued,
    { ...active, executionId: 'new' },
    { ...active, startedAt: null },
    { ...active, reservedMemoryBytes: 0 },
    { ...active, reservedTempDiskBytes: 0 },
  ]) {
    assert.throws(() => assertRescheduled(queued, invalid), assert.AssertionError)
  }
})

test('终态队列必须归还两种预留', () => {
  const released = { ...queued, status: 'released' }
  assertReleased(released)
  assert.throws(() => assertReleased(queued), assert.AssertionError)
  assert.throws(() => assertReleased({ ...released, reservedTempDiskBytes: 1 }), assert.AssertionError)
  assert.throws(() => assertReleased({ ...released, reservedMemoryBytes: 1 }), assert.AssertionError)
})

test('reap 首次快照拒绝进程、工作目录、临时文件或预留残留', () => {
  const reservation = { count: 0, memoryBytes: 0, tempDiskBytes: 0 }
  const clean = { reservation, processes: [], workEntries: 0, tmpFiles: 0 }
  assertImmediateReclaim(clean)
  for (const delta of [
    { processes: [{ pid: 1, executable: 'ffprobe' }] },
    { workEntries: 1 },
    { tmpFiles: 1 },
    ...Object.keys(reservation).map((key) => ({ reservation: { ...reservation, [key]: 1 } })),
  ]) {
    assert.throws(() => assertImmediateReclaim({ ...clean, ...delta }), assert.AssertionError)
  }
})

test('首次清理必须同时通过平台巡检与独立数据库核对', () => {
  const report = { executionQueueEntries: 0, observabilityRecords: 0 }
  const residual = { queueEntries: 0, observabilityRecords: 0, queueEntriesTotal: 0, observabilityTotal: 0 }
  assertBatchRemoval(report, residual)
  for (const invalid of [
    {},
    { executionQueueEntries: 0 },
    { observabilityRecords: 0 },
    { ...report, executionQueueEntries: 15 },
    { ...report, observabilityRecords: 2496 },
  ]) {
    assert.throws(() => assertBatchRemoval(invalid, residual), assert.AssertionError)
  }
  for (const key of Object.keys(residual)) {
    assert.throws(() => assertBatchRemoval(report, { ...residual, [key]: 1 }), assert.AssertionError)
  }
})

test('reap 使用独立签名的合成 worker，授权仅限本批 IC 工作域', () => {
  const identity = { issuer: 'test', audience: 'platform', environment: 'test', tenantId: 'synthetic' }
  const worker = createReaper(identity, 'ns_batch_ic')
  assert.equal(worker.grant.identityType, 'media-worker')
  assert.deepEqual(worker.grant.allowedScopes, ['media.worker'])
  assert.deepEqual(worker.grant.requiredScopes, ['media.worker'])
  assert.equal(worker.grant.ownerNamespace, 'ns_batch_ic')
  const [header, payload, signature] = worker.token().split('.')
  assert.ok(header && payload && signature)
  const message = Buffer.from(`${header}.${payload}`)
  assert.ok(verify(null, message, worker.grant.publicKey, Buffer.from(signature, 'base64url')))
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<string, unknown>
  assert.equal(claims.scope, 'media.worker')
  assert.equal(claims.ownerNamespace, worker.grant.ownerNamespace)
  assert.equal(claims.clientId, worker.grant.clientId)
  assert.equal(claims.actorId, worker.actorId)
})
