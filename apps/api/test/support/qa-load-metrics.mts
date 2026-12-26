import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execute = promisify(execFile)

export type LatencySummary = {
  count: number
  minMs: number
  p50Ms: number
  p95Ms: number
  maxMs: number
  meanMs: number
}

export type MemoryPeak = {
  samples: number
  peakTotalRssKb: number
  peakSelfRssKb: number
  peakServicesRssKb: number
  perProcess: Record<string, { peakRssKb: number; endRssKb: number }>
}

export type DiskPeak = {
  samples: number
  peakTotalKb: number
  peakByRoot: Record<string, number>
  lastByRoot: Record<string, number>
}

export type QueueReservationPeak = {
  peakConcurrentActive: number
  peakActiveTempDiskBytes: number
  peakActiveMemoryBytes: number
  maxJobTempDiskBytes: number
  completed: number
  active: number
  queued: number
  released: number
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function nearestRank(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1))
  return sorted[index] ?? 0
}

export function latencySummary(samples: readonly number[]): LatencySummary {
  if (samples.length === 0) return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0 }
  const sorted = [...samples].sort((left, right) => left - right)
  const total = sorted.reduce((sum, value) => sum + value, 0)
  return {
    count: sorted.length,
    minMs: round(sorted[0] ?? 0),
    p50Ms: round(nearestRank(sorted, 0.5)),
    p95Ms: round(nearestRank(sorted, 0.95)),
    maxMs: round(sorted.at(-1) ?? 0),
    meanMs: round(total / sorted.length),
  }
}

export class LoadMetrics {
  private readonly samples = new Map<string, number[]>()

  record(label: string, valueMs: number): void {
    const list = this.samples.get(label) ?? []
    list.push(valueMs)
    this.samples.set(label, list)
  }

  async timed<T>(label: string, task: () => Promise<T>): Promise<T> {
    return (await this.measure(label, task)).value
  }

  async measure<T>(label: string, task: () => Promise<T>): Promise<{ value: T; ms: number }> {
    const startedAt = performance.now()
    try {
      const value = await task()
      return { value, ms: performance.now() - startedAt }
    } finally {
      this.record(label, performance.now() - startedAt)
    }
  }

  summary(): Record<string, LatencySummary> {
    const out: Record<string, LatencySummary> = {}
    for (const [label, values] of [...this.samples.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      out[label] = latencySummary(values)
    }
    return out
  }
}

type MemoryState = {
  samples: number
  peakSelfRssKb: number
  perProcess: Record<string, { peakRssKb: number; endRssKb: number }>
}

type MemorySamplePayload = {
  stop: () => Promise<MemoryPeak>
}

function parsePsRss(stdout: string): Map<number, number> {
  const out = new Map<number, number>()
  for (const line of stdout.trim().split('\n')) {
    const [pidText, rssText] = line.trim().split(/\s+/u)
    const pid = Number(pidText)
    const rss = Number(rssText)
    if (Number.isSafeInteger(pid) && Number.isFinite(rss)) out.set(pid, rss)
  }
  return out
}

async function readRssKb(pids: readonly number[]): Promise<Map<number, number>> {
  if (pids.length === 0) return new Map()
  try {
    const { stdout } = await execute('ps', ['-o', 'pid=,rss=', '-p', pids.join(',')], { timeout: 2000 })
    return parsePsRss(stdout)
  } catch {
    return new Map()
  }
}

function memoryPeakOf(state: MemoryState): MemoryPeak {
  const perProcess: MemoryPeak['perProcess'] = {}
  let peakServices = 0
  for (const [name, entry] of Object.entries(state.perProcess)) {
    perProcess[name] = { ...entry }
    peakServices += entry.peakRssKb
  }
  return {
    samples: state.samples,
    peakTotalRssKb: state.peakSelfRssKb + peakServices,
    peakSelfRssKb: state.peakSelfRssKb,
    peakServicesRssKb: peakServices,
    perProcess,
  }
}

export function startMemorySampler(
  pids: Record<string, number> | (() => Record<string, number>),
  intervalMs = 120,
): MemorySamplePayload {
  const state: MemoryState = { samples: 0, peakSelfRssKb: 0, perProcess: {} }
  const current = typeof pids === 'function' ? pids : () => pids
  for (const name of Object.keys(current())) state.perProcess[name] = { peakRssKb: 0, endRssKb: 0 }
  let running = true
  const sample = async (): Promise<void> => {
    const selfKb = Math.round(process.memoryUsage().rss / 1024)
    const snapshot = current()
    const measured = await readRssKb(Object.values(snapshot))
    state.samples += 1
    if (selfKb > state.peakSelfRssKb) state.peakSelfRssKb = selfKb
    for (const [name, pid] of Object.entries(snapshot)) {
      const entry = (state.perProcess[name] ??= { peakRssKb: 0, endRssKb: 0 })
      const rss = measured.get(pid) ?? entry.endRssKb
      if (rss > entry.peakRssKb) entry.peakRssKb = rss
      entry.endRssKb = rss
    }
  }
  let pending: Promise<void> = Promise.resolve()
  const timer = setInterval(() => {
    pending = pending.then(sample, sample)
  }, intervalMs)
  return {
    stop: async () => {
      if (running) {
        running = false
        clearInterval(timer)
        await pending.catch(() => undefined)
        await sample().catch(() => undefined)
      }
      return memoryPeakOf(state)
    },
  }
}

function parseDu(stdout: string, roots: Record<string, string>): Record<string, number> {
  const byPath = new Map<string, number>()
  for (const line of stdout.split('\n')) {
    const tab = line.indexOf('\t')
    if (tab <= 0) continue
    const kb = Number(line.slice(0, tab).trim())
    const path = line.slice(tab + 1).trim()
    if (Number.isFinite(kb)) byPath.set(path, kb)
  }
  const out: Record<string, number> = {}
  for (const [label, path] of Object.entries(roots)) out[label] = byPath.get(path) ?? 0
  return out
}

type DiskSamplePayload = {
  stop: () => Promise<DiskPeak>
}

export function startDiskSampler(roots: Record<string, string>, intervalMs = 250): DiskSamplePayload {
  let samples = 0
  let peakTotalKb = 0
  const peakByRoot: Record<string, number> = {}
  let lastByRoot: Record<string, number> = {}
  for (const label of Object.keys(roots)) {
    peakByRoot[label] = 0
    lastByRoot[label] = 0
  }
  const sample = async (): Promise<void> => {
    const paths = Object.values(roots)
    const { stdout } = await execute('du', ['-sk', ...paths], {
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    }).catch(() => ({ stdout: '' }))
    lastByRoot = parseDu(stdout, roots)
    samples += 1
    let total = 0
    for (const [label, value] of Object.entries(lastByRoot)) {
      total += value
      if (value > (peakByRoot[label] ?? 0)) peakByRoot[label] = value
    }
    if (total > peakTotalKb) peakTotalKb = total
  }
  let pending: Promise<void> = Promise.resolve()
  const timer = setInterval(() => {
    pending = pending.then(sample, sample)
  }, intervalMs)
  let stopped = false
  return {
    stop: async () => {
      if (stopped)
        return { samples, peakTotalKb, peakByRoot: { ...peakByRoot }, lastByRoot: { ...lastByRoot } }
      stopped = true
      clearInterval(timer)
      await pending.catch(() => undefined)
      await sample().catch(() => undefined)
      return { samples, peakTotalKb, peakByRoot: { ...peakByRoot }, lastByRoot: { ...lastByRoot } }
    },
  }
}

type IntervalRow = {
  status: string
  tempDiskBytes: number
  memoryBytes: number
  startedAt: string | null
  releasedAt: string | null
}

function intervalTime(row: IntervalRow, terminalFallback: number): { start: number; end: number } {
  const start = row.startedAt === null ? Number.NaN : Date.parse(row.startedAt)
  const end = row.releasedAt === null ? terminalFallback : Date.parse(row.releasedAt)
  return { start, end }
}

type ReservationPoint = { at: number; delta: number; temp: number; memory: number }

function reservationPoints(rows: readonly IntervalRow[], now: number): ReservationPoint[] {
  const points: ReservationPoint[] = []
  for (const row of rows) {
    const { start, end } = intervalTime(row, now)
    // 已释放的预留按 [start, end) 计，同刻先释放再启动。未释放的任务在采集时仍占用资源。
    if (!Number.isFinite(start) || (row.releasedAt !== null && end === start)) continue
    const finish = Number.isFinite(end) && end >= start ? end : now
    points.push({ at: start, delta: 1, temp: row.tempDiskBytes, memory: row.memoryBytes })
    if (row.releasedAt !== null) {
      points.push({ at: finish, delta: -1, temp: -row.tempDiskBytes, memory: -row.memoryBytes })
    }
  }
  return points.sort((left, right) => left.at - right.at || left.delta - right.delta)
}

function reservationPeaks(
  points: readonly ReservationPoint[],
): Pick<QueueReservationPeak, 'peakConcurrentActive' | 'peakActiveTempDiskBytes' | 'peakActiveMemoryBytes'> {
  let concurrent = 0
  let temp = 0
  let memory = 0
  let peakConcurrent = 0
  let peakTemp = 0
  let peakMemory = 0
  for (const point of points) {
    concurrent += point.delta
    temp += point.temp
    memory += point.memory
    peakConcurrent = Math.max(peakConcurrent, concurrent)
    peakTemp = Math.max(peakTemp, temp)
    peakMemory = Math.max(peakMemory, memory)
  }
  return {
    peakConcurrentActive: peakConcurrent,
    peakActiveTempDiskBytes: peakTemp,
    peakActiveMemoryBytes: peakMemory,
  }
}

function rowStatusSummary(
  rows: readonly IntervalRow[],
): Pick<QueueReservationPeak, 'maxJobTempDiskBytes' | 'completed' | 'active' | 'queued' | 'released'> {
  let maxJobTempDiskBytes = 0
  let completed = 0
  let active = 0
  let queued = 0
  let released = 0
  for (const row of rows) {
    if (row.status === 'active') active += 1
    if (row.status === 'queued') queued += 1
    if (row.status === 'released') released += 1
    if (row.status === 'released') completed += 1
    maxJobTempDiskBytes = Math.max(maxJobTempDiskBytes, row.tempDiskBytes)
  }
  return { maxJobTempDiskBytes, completed, active, queued, released }
}

export function queueReservationPeak(rows: readonly IntervalRow[]): QueueReservationPeak {
  const now = Date.now()
  return {
    ...reservationPeaks(reservationPoints(rows, now)),
    ...rowStatusSummary(rows),
  }
}
