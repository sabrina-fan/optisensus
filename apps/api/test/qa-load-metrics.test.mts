import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  casCheck,
  cleanupChecks,
  concurrencyCheck,
  latencyChecks,
  resourceChecks,
  recordCapacity,
} from './support/qa-load-acceptance.mts'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  latencySummary,
  LoadMetrics,
  queueReservationPeak,
  startDiskSampler,
  startMemorySampler,
} from './support/qa-load-metrics.mts'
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

test('采集不到托管进程或测试目录时不能计作有效采样', async () => {
  const disk = await startDiskSampler({ absent: '/nonexistent/qa-load-missing' }).stop()
  const memory = await startMemorySampler({ absent: 2147483647 }).stop()
  assert.equal(disk.samples, 0)
  assert.equal(memory.samples, 0)
})

function normalLatency(n: number, depth: number) {
  return {
    'upload.total': latencySummary(Array(n).fill(1000)),
    'preview.ensure': latencySummary(Array(n).fill(2000)),
    'preview.ensure.playback': latencySummary(Array(n).fill(5)),
    'depth.submit': latencySummary(Array(depth).fill(1000)),
    'depth.submit.video': latencySummary(Array(depth).fill(5)),
    'book.batch30': latencySummary([120000]),
  }
}

test('正常组按各自样本数验收，含边界、超标、缺项、少测和零排队', () => {
  const baseline = latencyChecks('baseline', normalLatency(1, 1), latencySummary([0]))
  assert.equal(baseline.length, 7)
  assert.ok(baseline.every((check) => check.passed))
  const group: Record<string, ReturnType<typeof latencySummary>> = normalLatency(4, 8)
  const waits = latencySummary([0, 0, 0, 500])
  assert.ok(latencyChecks('concurrent', group, waits).every((check) => check.passed))
  delete group['preview.ensure.playback']
  group['upload.total'] = latencySummary([1, 2, 3, 1001])
  group['depth.submit'] = latencySummary([1])
  group['book.batch30'] = latencySummary([120001])
  const checks = latencyChecks('concurrent', group, latencySummary([0, 0, 0, 501]))
  assert.deepEqual(
    checks.filter((check) => !check.passed).map((check) => check.metric),
    ['upload.total', 'preview.ensure.playback', 'depth.submit', 'book.batch30', 'queueWait'],
  )
})

test('每批只认当轮 CAS 增量，恰好一半通过，少一次命中或计数缺失失败', () => {
  assert.equal(casCheck({ hits: 24, misses: 24 }).rate, 0.5)
  assert.ok(casCheck({ hits: 24, misses: 24 }).passed)
  for (const delta of [
    { hits: 23, misses: 24 },
    { hits: 0, misses: 0 },
    { hits: 24 },
    { misses: 24 },
    { hits: 24, misses: -1 },
  ]) {
    assert.equal(casCheck(delta).passed, false)
  }
})

test('故障队列与正常组同样检查 3 GiB RSS 和 1 GiB 目录，缺采样或多 1 KiB 均失败', () => {
  const memory = { samples: 1, peakTotalRssKb: 3145728 }
  const disk = { samples: 1, peakTotalKb: 1048576 }
  const accepted = () => resourceChecks({ memory, disk }).map((check) => check.passed)
  assert.deepEqual(accepted(), [true, true])
  memory.peakTotalRssKb++
  disk.samples = 0
  assert.deepEqual(accepted(), [false, false])
  memory.peakTotalRssKb--
  memory.samples = 0
  disk.samples = 1
  disk.peakTotalKb++
  assert.deepEqual(accepted(), [false, false])
})

test('超标与缺测先写安全 JSON，再按阶段报告所有失败', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'qa-load-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'capacity.json')
  const residual = { queueEntries: 0, observabilityRecords: 0, queueEntriesTotal: 0, observabilityTotal: 0 }
  const cleanup = cleanupChecks({
    testRunId: 'synthetic',
    cleanup: { status: 'ok' },
    workspaceRemoved: true,
    residual,
  })
  const checks = {
    baseline: [casCheck({ hits: 12, misses: 12 })],
    cleanup,
    concurrent: [casCheck({ hits: 12, misses: 13 })],
    queues: resourceChecks({
      memory: { samples: 0, peakTotalRssKb: 0 },
      disk: { samples: 1, peakTotalKb: 1 },
    }),
  }
  await assert.rejects(recordCapacity(path, {}, checks, []), /concurrent.casHitRate.*queues.peakTotalRssKb/u)
  const result: unknown = JSON.parse(await readFile(path, 'utf8'))
  assert.deepEqual(result, {
    acceptance: { passed: false, checks, failures: ['concurrent.casHitRate', 'queues.peakTotalRssKb'] },
  })
  assert.equal(checks.concurrent[0]?.minRate, 0.5)
  await assert.rejects(
    recordCapacity(path, { value: 'synthetic-marker' }, checks, ['synthetic-marker']),
    /凭据/u,
  )
  assert.doesNotMatch(await readFile(path, 'utf8'), /synthetic-marker/u)
  await assert.rejects(recordCapacity(path, {}, { cleanup }, []), /baseline.*concurrent.*queues/u)
  const passing = {
    ...checks,
    concurrent: checks.baseline,
    queues: resourceChecks({
      memory: { samples: 1, peakTotalRssKb: 3145728 },
      disk: { samples: 1, peakTotalKb: 1048576 },
    }),
  }
  await recordCapacity(path, {}, passing, [])
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')) as unknown, {
    acceptance: { passed: true, checks: passing, failures: [] },
  })
  residual.queueEntriesTotal = 1
  const dirty = cleanupChecks({
    testRunId: 'synthetic',
    cleanup: { status: 'ok' },
    workspaceRemoved: true,
    residual,
  })
  await assert.rejects(
    recordCapacity(path, {}, { ...passing, cleanup: dirty }, []),
    /cleanup.queueEntriesTotal/u,
  )
})

test('相同峰值按各队列实际配置判定，配置或测量缺失不能通过', () => {
  assert.ok(concurrencyCheck('browser', 2, 2).passed)
  assert.equal(concurrencyCheck('render', 2, 1).passed, false)
  assert.equal(concurrencyCheck('model', 1, undefined).passed, false)
  assert.equal(concurrencyCheck('book', undefined, 4).passed, false)
})

test('真实采样先按原值判定，略超上限或混入无效样本不可通过', () => {
  const metrics = new LoadMetrics()
  metrics.record('upload.total', 1000.001)
  metrics.record('preview.ensure', Number.NaN)
  const checks = latencyChecks(
    'baseline',
    { ...normalLatency(1, 1), ...metrics.summary() },
    latencySummary([0]),
  )
  assert.deepEqual(
    checks.filter((item) => !item.passed).map((item) => item.metric),
    ['upload.total', 'preview.ensure'],
  )
})
