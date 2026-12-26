import assert from 'node:assert/strict'
import type {
  RuntimeQueueRow,
  RuntimeResidualCounts,
} from '../../../../infrastructure/database/support/qa-load-runtime-db.mts'

type Reservation = Pick<RuntimeQueueRow, 'status' | 'reservedMemoryBytes' | 'reservedTempDiskBytes'>
type QueueState = Reservation & Pick<RuntimeQueueRow, 'executionId' | 'executionStatus' | 'startedAt'>

export function assertReleased(queue: Reservation): void {
  assert.equal(queue.status, 'released')
  assert.equal(queue.reservedMemoryBytes, 0)
  assert.equal(queue.reservedTempDiskBytes, 0)
}

export function assertRescheduled(before: QueueState, after: QueueState): void {
  assert.equal(before.status, 'queued')
  assert.equal(before.executionStatus, 'queued')
  assert.equal(before.startedAt, null)
  assert.equal(before.reservedMemoryBytes, 0)
  assert.equal(before.reservedTempDiskBytes, 0)
  assert.equal(after.executionId, before.executionId)
  assert.equal(after.executionStatus, 'running')
  assert.equal(after.status, 'active')
  assert.ok(after.startedAt)
  assert.ok(after.reservedMemoryBytes > 0)
  assert.ok(after.reservedTempDiskBytes > 0)
}

export function assertImmediateReclaim(snapshot: {
  reservation: { count: number; memoryBytes: number; tempDiskBytes: number }
  processes: readonly unknown[]
  workEntries: number
  tmpFiles: number
}): void {
  assert.deepEqual(snapshot.reservation, { count: 0, memoryBytes: 0, tempDiskBytes: 0 })
  assert.deepEqual(snapshot.processes, [], 'reap 返回时仍有工作区进程')
  assert.equal(snapshot.workEntries, 0, 'reap 返回时仍有 worker 工作目录')
  assert.equal(snapshot.tmpFiles, 0, 'reap 返回时仍有 CAS 临时文件')
}

export function assertBatchRemoval(
  remaining: Record<string, unknown> | undefined,
  residual: RuntimeResidualCounts,
): void {
  assert.equal(remaining?.executionQueueEntries, 0, '平台巡检必须报告本批队列无残留')
  assert.equal(remaining?.observabilityRecords, 0, '平台巡检必须报告本批观测记录无残留')
  assert.deepEqual(residual, {
    queueEntries: 0,
    observabilityRecords: 0,
    queueEntriesTotal: 0,
    observabilityTotal: 0,
  })
}
