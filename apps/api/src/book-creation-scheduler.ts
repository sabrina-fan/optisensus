import { BookError } from './books/errors.js'

const DEFAULT_MAX_PARALLEL = 4
const DEFAULT_DISK_BUDGET = 64 * 1024 * 1024 * 1024
const DEFAULT_ADMISSION_WAIT_MS = 120_000
export const ITEM_DISK_BASE_BYTES = 2 * 1024 * 1024

function positiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw.length === 0) return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback
}

export function estimateItemBytes(audioByteSize: number | undefined): number {
  const audio = typeof audioByteSize === 'number' && audioByteSize > 0 ? audioByteSize : 0
  return ITEM_DISK_BASE_BYTES + audio * 2
}

type AdmissionWaiter = {
  estimate: number
  resolve: (release: () => void) => void
  reject: (error: unknown) => void
  timer: ReturnType<typeof setTimeout> | undefined
}

class CreationScheduler {
  readonly maxParallel = Math.max(1, positiveIntEnv('OPTISENSUS_CREATION_MAX_PARALLEL', DEFAULT_MAX_PARALLEL))
  readonly diskBudgetBytes = positiveIntEnv('OPTISENSUS_CREATION_DISK_BUDGET_BYTES', DEFAULT_DISK_BUDGET)
  readonly admissionWaitMs = positiveIntEnv(
    'OPTISENSUS_CREATION_ADMISSION_WAIT_MS',
    DEFAULT_ADMISSION_WAIT_MS,
  )

  private active = 0
  private queued = 0
  private peakActive = 0
  private peakQueued = 0
  private slotWaiters: (() => void)[] = []
  private reservedBytes = 0
  private peakReservedBytes = 0
  private admissionWaiters: AdmissionWaiter[] = []
  private completed = 0
  private rejected = 0

  async acquireSlot(): Promise<() => void> {
    if (this.active < this.maxParallel) {
      this.active += 1
      if (this.active > this.peakActive) this.peakActive = this.active
      return () => this.releaseSlot()
    }
    this.queued += 1
    if (this.queued > this.peakQueued) this.peakQueued = this.queued
    await new Promise<void>((resolve) => {
      this.slotWaiters.push(resolve)
    })
    this.queued = Math.max(0, this.queued - 1)
    if (this.active > this.peakActive) this.peakActive = this.active
    return () => this.releaseSlot()
  }

  private releaseSlot(): void {
    this.completed += 1
    const next = this.slotWaiters.shift()
    if (next !== undefined) {
      // 保持 active 不降，直接交接给下一个等待任务。
      next()
      return
    }
    this.active = Math.max(0, this.active - 1)
  }

  private fits(estimate: number): boolean {
    return this.reservedBytes + estimate <= this.diskBudgetBytes
  }

  private reserveNow(estimate: number): () => void {
    this.reservedBytes += estimate
    if (this.reservedBytes > this.peakReservedBytes) this.peakReservedBytes = this.reservedBytes
    let released = false
    return () => {
      if (released) return
      released = true
      this.reservedBytes = Math.max(0, this.reservedBytes - estimate)
      this.wakeAdmissions()
    }
  }

  private wakeAdmissions(): void {
    const waiting = this.admissionWaiters
    this.admissionWaiters = []
    for (const waiter of waiting) {
      if (this.fits(waiter.estimate)) {
        if (waiter.timer !== undefined) clearTimeout(waiter.timer)
        waiter.resolve(this.reserveNow(waiter.estimate))
        continue
      }
      this.admissionWaiters.push(waiter)
    }
  }

  async reserve(estimateBytes: number): Promise<() => void> {
    const estimate = Math.max(1, Math.floor(estimateBytes))
    if (estimate > this.diskBudgetBytes) {
      this.rejected += 1
      throw new BookError('BOOK_CREATION_DISK_QUOTA', '磁盘配额不足，批量创作未能受理。')
    }
    if (this.fits(estimate) && this.admissionWaiters.length === 0) return this.reserveNow(estimate)
    return new Promise<() => void>((resolve, reject) => {
      const waiter: AdmissionWaiter = {
        estimate,
        resolve,
        reject,
        timer: undefined,
      }
      if (this.admissionWaitMs > 0) {
        waiter.timer = setTimeout(() => {
          this.admissionWaiters = this.admissionWaiters.filter((entry) => entry !== waiter)
          this.rejected += 1
          reject(new BookError('BOOK_CREATION_QUEUE_TIMEOUT', '磁盘配额等待超时，请稍后重试。'))
        }, this.admissionWaitMs)
      }
      this.admissionWaiters.push(waiter)
    })
  }

  snapshot(): Record<string, number> {
    return {
      maxParallel: this.maxParallel,
      active: this.active,
      queued: this.queued,
      peakActive: this.peakActive,
      peakQueued: this.peakQueued,
      reservedBytes: this.reservedBytes,
      peakReservedBytes: this.peakReservedBytes,
      diskBudgetBytes: this.diskBudgetBytes,
      completed: this.completed,
      rejected: this.rejected,
      waitingAdmissions: this.admissionWaiters.length,
    }
  }

  summary(): {
    maxParallel: number
    peakActive: number
    peakQueued: number
    peakReservedBytes: number
    diskBudgetBytes: number
  } {
    const state = this.snapshot()
    return {
      maxParallel: state.maxParallel!,
      peakActive: state.peakActive!,
      peakQueued: state.peakQueued!,
      peakReservedBytes: state.peakReservedBytes!,
      diskBudgetBytes: state.diskBudgetBytes!,
    }
  }
}

const singleton = new CreationScheduler()

export function creationScheduler(): CreationScheduler {
  return singleton
}

export function creationSchedulerStatus(): Record<string, number> {
  return singleton.snapshot()
}
