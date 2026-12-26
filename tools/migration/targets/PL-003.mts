import type { ExecutorQueue } from '../../../apps/api/src/executor-policy.ts'
import { runAdapter } from '../adapter.mts'

const { ExecutorError, parseExecutorJobRequest } = await import('../../../apps/api/src/executor-policy.ts')
const { BookError } = await import('../../../apps/api/src/books/errors.ts')

// 独立适配器进程内，在创建调度器前固定合成容量。
process.env.OPTISENSUS_CREATION_MAX_PARALLEL = '1'
process.env.OPTISENSUS_CREATION_DISK_BUDGET_BYTES = '5000000'
process.env.OPTISENSUS_CREATION_ADMISSION_WAIT_MS = '200'
const { creationScheduler, creationSchedulerStatus } =
  await import('../../../apps/api/src/book-creation-scheduler.ts')
const scheduler = creationScheduler()

function slots() {
  const { active, queued } = creationSchedulerStatus()
  return { active, queued }
}

function disk() {
  const { reservedBytes, waitingAdmissions } = creationSchedulerStatus()
  return { reservedBytes, waitingAdmissions }
}

type DiskInput = { first?: number; second: number; releaseFirst?: boolean }
type Input = DiskInput | { slots: 1 | 2 } | { queue: ExecutorQueue; resources: Record<string, number> }

async function diskAdmission(input: DiskInput) {
  let release = input.first === undefined ? undefined : await scheduler.reserve(input.first)
  const next = scheduler.reserve(input.second)
  const pending = disk()
  if (input.releaseFirst) {
    release?.()
    release = undefined
  }
  let result
  try {
    const finish = await next
    result = { admitted: disk().reservedBytes }
    finish()
  } catch (error) {
    if (
      !(error instanceof BookError) ||
      (error.code !== 'BOOK_CREATION_QUEUE_TIMEOUT' && error.code !== 'BOOK_CREATION_DISK_QUOTA')
    )
      throw error
    result = { code: error.code, rejected: disk() }
  } finally {
    release?.()
  }
  return { pending, ...result, after: disk() }
}

await runAdapter(async (input: Input) => {
  if ('slots' in input) {
    const requests = Array.from({ length: input.slots }, () => scheduler.acquireSlot())
    const states = []
    for (const request of requests) {
      const release = await request
      states.push(slots())
      release()
    }
    return [...states, slots()]
  }
  if ('second' in input) return diskAdmission(input)
  try {
    const {
      heavy,
      resources: { gpuSlots, gpuMemoryBytes },
    } = parseExecutorJobRequest(input)
    return { heavy, gpuSlots, gpuMemoryBytes }
  } catch (error) {
    if (error instanceof ExecutorError && error.code === 'INVALID_INPUT') return { code: error.code }
    throw error
  }
})
