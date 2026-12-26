import assert from 'node:assert/strict'
import test from 'node:test'
import { latencySummary, LoadMetrics, queueReservationPeak } from './support/qa-load-metrics.mts'
import { QUEUE_VIDEO_MS } from './support/qa-load-queue-shared.mts'

test('FFmpeg 样片时长在队列报告中以毫秒记录', () => {
  assert.deepEqual(QUEUE_VIDEO_MS, [240000, 60000, 16000, 240000, 60000, 240000, 240000])
})

function reservation(start: number | null, end: number | null, tempDiskBytes: number, memoryBytes: number) {
  return {
    status: end !== null ? 'released' : start === null ? 'queued' : 'active',
    startedAt: start === null ? null : new Date(start).toISOString(),
    releasedAt: end === null ? null : new Date(end).toISOString(),
    tempDiskBytes,
    memoryBytes,
  }
}

test('同一毫秒交接先释放再启动，跨越交接的预留持续有效', () => {
  const rows = [
    reservation(0, 20, 2, 3),
    reservation(1, 10, 70, 4),
    reservation(2, 10, 20, 5),
    reservation(10, 15, 4, 80),
    reservation(10, 18, 6, 30),
  ]
  // 交接前为 3 个、92 B 盘、12 B 内存，交接后为 3 个、12 B 盘、113 B 内存。
  const expected = {
    peakConcurrentActive: 3,
    peakActiveTempDiskBytes: 92,
    peakActiveMemoryBytes: 113,
    maxJobTempDiskBytes: 70,
    completed: 5,
    active: 0,
    queued: 0,
    released: 5,
  }
  assert.deepEqual(queueReservationPeak(rows), expected)
  assert.deepEqual(queueReservationPeak(rows.toReversed()), expected)
})

test('仅重叠 1 ms 也计入全部预留，后续单任务可独立刷新内存峰值', () => {
  const peak = queueReservationPeak([
    reservation(9, 20, 60, 7),
    reservation(25, 30, 1, 40),
    reservation(0, 10, 50, 8),
  ])
  assert.equal(peak.peakConcurrentActive, 2)
  assert.equal(peak.peakActiveTempDiskBytes, 110)
  assert.equal(peak.peakActiveMemoryBytes, 40)
})

test('启动后取消保留历史占用，未启动取消和排队只计入行统计，仍执行的预留延续至采集时', () => {
  const rows = [
    { ...reservation(null, 5, 900, 800), executionStatus: 'cancelled' },
    { ...reservation(1, 6, 20, 80), executionStatus: 'cancelled' },
    reservation(null, null, 700, 600),
    reservation(3, null, 30, 10),
    reservation(9, null, 40, 20),
  ]
  assert.deepEqual(queueReservationPeak(rows), {
    peakConcurrentActive: 2,
    peakActiveTempDiskBytes: 70,
    peakActiveMemoryBytes: 90,
    maxJobTempDiskBytes: 900,
    completed: 2,
    active: 2,
    queued: 1,
    released: 2,
  })
})

test('零时长区间不占用交接后的预留，采集时刚启动的任务仍计入', (t) => {
  t.mock.method(Date, 'now', () => 10)
  const peak = queueReservationPeak([
    reservation(1, 10, 2, 3),
    reservation(10, 10, 90, 80),
    reservation(10, null, 5, 7),
  ])
  assert.equal(peak.peakConcurrentActive, 1)
  assert.equal(peak.peakActiveTempDiskBytes, 5)
  assert.equal(peak.peakActiveMemoryBytes, 7)
  assert.equal(peak.released, 2)
  assert.equal(peak.active, 1)
})

test('空队列没有任务或预留', () => {
  assert.deepEqual(queueReservationPeak([]), {
    peakConcurrentActive: 0,
    peakActiveTempDiskBytes: 0,
    peakActiveMemoryBytes: 0,
    maxJobTempDiskBytes: 0,
    completed: 0,
    active: 0,
    queued: 0,
    released: 0,
  })
})

test('最近秩 P95 在 19、20、21 条时分别取第 19、19、20 项', () => {
  const samples = Object.freeze([1000, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 19])
  assert.equal(latencySummary(samples.slice(0, 19)).p95Ms, 1000)
  assert.deepEqual(latencySummary(samples), {
    count: 20,
    minMs: 1,
    p50Ms: 10,
    p95Ms: 19,
    maxMs: 1000,
    meanMs: 59.5,
  })
  assert.equal(latencySummary([...samples, 20.126]).p95Ms, 20.13)
})

test('未采集标签、空样本和实际零延迟可区分，分组 P95 互不混入', () => {
  const metrics = new LoadMetrics()
  assert.deepEqual(metrics.summary(), {})
  metrics.record('queue', 0)
  metrics.record('upload', 5)
  metrics.record('upload', 90)
  const summary = metrics.summary()
  assert.equal(Object.hasOwn(summary, 'preview'), false)
  assert.deepEqual(latencySummary([]), { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0 })
  assert.deepEqual(summary.queue, { count: 1, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0 })
  assert.deepEqual(summary.upload, { count: 2, minMs: 5, p50Ms: 5, p95Ms: 90, maxMs: 90, meanMs: 47.5 })
})
