import { runAdapter } from '../adapter.mts'
import type { ExecutorJobRequest } from '../../../apps/api/src/executor-policy.ts'

process.env.OPTISENSUS_CREATION_MAX_PARALLEL = '1'
process.env.OPTISENSUS_CREATION_DISK_BUDGET_BYTES = '100'
process.env.OPTISENSUS_CREATION_ADMISSION_WAIT_MS = '100'
const { creationScheduler, creationSchedulerStatus } =
  await import('../../../apps/api/src/book-creation-scheduler.ts')
const { BookError } = await import('../../../apps/api/src/books/errors.ts')
const { ExecutorError, parseExecutorJobRequest } = await import('../../../apps/api/src/executor-policy.ts')

function occupancy() {
  const { active, queued, reservedBytes, waitingAdmissions } = creationSchedulerStatus()
  return [active, queued, reservedBytes, waitingAdmissions]
}

function resourcesFor(input: Omit<ExecutorJobRequest, 'heavy'>) {
  try {
    const {
      heavy,
      resources: { gpuSlots, gpuMemoryBytes },
    } = parseExecutorJobRequest(input)
    return { heavy, gpuSlots, gpuMemoryBytes }
  } catch (error) {
    if (error instanceof ExecutorError && error.code === 'INVALID_INPUT') return { error: error.code }
    throw error
  }
}
await runAdapter(
  async (input: Omit<ExecutorJobRequest, 'heavy'> | { first: number; next: number; hold?: boolean }) => {
    if ('queue' in input) return resourcesFor(input)
    const scheduler = creationScheduler()
    let releaseDisk
    try {
      releaseDisk = await scheduler.reserve(input.first)
    } catch (error) {
      if (error instanceof BookError && error.code === 'BOOK_CREATION_DISK_QUOTA')
        return { error: error.code, end: occupancy() }
      throw error
    }
    if (input.hold) {
      try {
        const free = await scheduler.reserve(input.next)
        const admitted = occupancy()
        free()
        releaseDisk()
        return { admitted, end: occupancy() }
      } catch (error) {
        if (!(error instanceof BookError && error.code === 'BOOK_CREATION_QUEUE_TIMEOUT')) throw error
        const afterTimeout = occupancy()
        releaseDisk()
        return { error: error.code, afterTimeout, end: occupancy() }
      }
    }
    const releaseSlot = await scheduler.acquireSlot()
    const next = Promise.all([scheduler.acquireSlot(), scheduler.reserve(input.next)])
    const waiting = occupancy()
    releaseSlot()
    releaseDisk()
    const [finish, free] = await next
    const resumed = occupancy()
    finish()
    free()
    return { waiting, resumed, end: occupancy() }
  },
)
