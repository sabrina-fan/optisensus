import { randomUUID } from 'node:crypto'
import {
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  ExecutorError,
  type ExecutorJobRequest,
  type ExecutorPools,
  type ExecutorQueue,
  type ExecutorResources,
} from './executor-policy.js'

type Row = Record<string, unknown>

export type ExecutorScope = {
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
}

export type ExecutorJobRecord = {
  readonly id: string
  readonly workspaceId: string
  readonly ownerNamespace: string
  readonly workbench: string
  readonly projectId: string
  readonly queue: ExecutorQueue
  readonly heavy: boolean
  readonly status: string
  readonly resources: ExecutorResources
  readonly reserved: ExecutorResources
  readonly queueSeq: number
  readonly createdByUserId: string
  readonly createdAt: Date
  readonly updatedAt: Date
  readonly startedAt: Date | null
  readonly terminalAt: Date | null
  readonly errorCode: string | null
}

export type ExecutorStore = {
  enqueue(input: {
    readonly scope: ExecutorScope
    readonly userId: string
    readonly request: ExecutorJobRequest
    readonly pools: ExecutorPools
    readonly now: Date
  }): Promise<ExecutorJobRecord>
  list(scope: ExecutorScope): Promise<ExecutorJobRecord[]>
  find(scope: ExecutorScope, jobId: string): Promise<ExecutorJobRecord | null>
  start(input: {
    readonly scope: ExecutorScope
    readonly jobId: string
    readonly pools: ExecutorPools
    readonly now: Date
  }): Promise<ExecutorJobRecord>
  complete(input: {
    readonly scope: ExecutorScope
    readonly jobId: string
    readonly now: Date
  }): Promise<ExecutorJobRecord>
  cancel(input: {
    readonly scope: ExecutorScope
    readonly jobId: string
    readonly now: Date
  }): Promise<ExecutorJobRecord>
  disconnect(): Promise<void>
}

type RawQueryable = {
  $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>
}

type MutableResources = {
  cpuCores: number
  memoryBytes: number
  tempDiskBytes: number
  gpuSlots: number
  gpuMemoryBytes: number
}

function isQueue(value: string): value is ExecutorQueue {
  return value === 'render' || value === 'browser' || value === 'model'
}

function numOf(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string' && value.trim().length > 0) return Number(value)
  throw new Error('执行任务记录缺少有效数字')
}

function dateOf(value: unknown): Date {
  if (value instanceof Date) return value
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value)
  throw new Error('执行任务记录缺少有效时间')
}

function dateOrNull(value: unknown): Date | null {
  return value === null || value === undefined ? null : dateOf(value)
}

function resourcesOf(row: Row): ExecutorResources {
  return {
    cpuCores: numOf(row.cpuCores),
    memoryBytes: numOf(row.memoryBytes),
    tempDiskBytes: numOf(row.tempDiskBytes),
    gpuSlots: numOf(row.gpuSlots),
    gpuMemoryBytes: numOf(row.gpuMemoryBytes),
  }
}

function reservedOf(row: Row): ExecutorResources {
  return {
    cpuCores: numOf(row.reservedCpuCores),
    memoryBytes: numOf(row.reservedMemoryBytes),
    tempDiskBytes: numOf(row.reservedTempDiskBytes),
    gpuSlots: numOf(row.reservedGpuSlots),
    gpuMemoryBytes: numOf(row.reservedGpuMemoryBytes),
  }
}

function toJob(row: Row): ExecutorJobRecord {
  const queue = String(row.queue)
  if (!isQueue(queue)) throw new Error('执行任务队列无效')
  return {
    id: String(row.id),
    workspaceId: String(row.workspaceId),
    ownerNamespace: String(row.ownerNamespace),
    workbench: String(row.workbench),
    projectId: String(row.projectId),
    queue,
    heavy: row.heavy === true,
    status: String(row.status),
    resources: resourcesOf(row),
    reserved: reservedOf(row),
    queueSeq: numOf(row.queueSeq),
    createdByUserId: String(row.createdByUserId),
    createdAt: dateOf(row.createdAt),
    updatedAt: dateOf(row.updatedAt),
    startedAt: dateOrNull(row.startedAt),
    terminalAt: dateOrNull(row.terminalAt),
    errorCode: typeof row.errorCode === 'string' ? row.errorCode : null,
  }
}

function scopeWhere(scope: ExecutorScope): Record<string, unknown> {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
    projectId: scope.projectId,
  }
}

function isTerminal(status: string): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled'
}

async function capacityLock(tx: object): Promise<void> {
  const raw = tx as unknown as RawQueryable
  await raw.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(hashtextextended('optisensus:executor_capacity', 0::bigint))) AS "lock_call"`
}

function withCapacity<T>(
  client: ConnectedBusinessClient,
  work: (tx: BusinessModels) => Promise<T>,
): Promise<T> {
  return client.$transaction(async (transaction) => {
    await capacityLock(transaction)
    return work(transaction)
  })
}

function sumReserved(rows: readonly Row[]): MutableResources {
  const total: MutableResources = {
    cpuCores: 0,
    memoryBytes: 0,
    tempDiskBytes: 0,
    gpuSlots: 0,
    gpuMemoryBytes: 0,
  }
  for (const row of rows) {
    const reserved = reservedOf(row)
    total.cpuCores += reserved.cpuCores
    total.memoryBytes += reserved.memoryBytes
    total.tempDiskBytes += reserved.tempDiskBytes
    total.gpuSlots += reserved.gpuSlots
    total.gpuMemoryBytes += reserved.gpuMemoryBytes
  }
  return total
}

function exceedsPool(
  used: MutableResources,
  request: ExecutorResources,
  limits: ExecutorPoolLimits,
): boolean {
  return (
    used.cpuCores + request.cpuCores > limits.cpuCores ||
    used.memoryBytes + request.memoryBytes > limits.memoryBytes ||
    used.tempDiskBytes + request.tempDiskBytes > limits.tempDiskBytes ||
    used.gpuSlots + request.gpuSlots > limits.gpuSlots ||
    used.gpuMemoryBytes + request.gpuMemoryBytes > limits.gpuMemoryBytes
  )
}

type ExecutorPoolLimits = ExecutorPools[ExecutorQueue]

function createData(input: {
  readonly scope: ExecutorScope
  readonly userId: string
  readonly request: ExecutorJobRequest
  readonly queueSeq: number
  readonly now: Date
}): Row {
  const resources = input.request.resources
  return {
    id: `exj_${randomUUID()}`,
    ...scopeWhere(input.scope),
    queue: input.request.queue,
    heavy: input.request.heavy,
    status: 'queued',
    cpuCores: resources.cpuCores,
    memoryBytes: BigInt(resources.memoryBytes),
    tempDiskBytes: BigInt(resources.tempDiskBytes),
    gpuSlots: resources.gpuSlots,
    gpuMemoryBytes: BigInt(resources.gpuMemoryBytes),
    reservedCpuCores: resources.cpuCores,
    reservedMemoryBytes: BigInt(resources.memoryBytes),
    reservedTempDiskBytes: BigInt(resources.tempDiskBytes),
    reservedGpuSlots: resources.gpuSlots,
    reservedGpuMemoryBytes: BigInt(resources.gpuMemoryBytes),
    queueSeq: BigInt(input.queueSeq),
    createdByUserId: input.userId,
    createdAt: input.now,
    updatedAt: input.now,
    startedAt: null,
    terminalAt: null,
    errorCode: null,
  }
}

function releaseData(status: string, now: Date, errorCode: string | null): Row {
  return {
    status,
    reservedCpuCores: 0,
    reservedMemoryBytes: BigInt(0),
    reservedTempDiskBytes: BigInt(0),
    reservedGpuSlots: 0,
    reservedGpuMemoryBytes: BigInt(0),
    terminalAt: now,
    updatedAt: now,
    errorCode,
  }
}

async function enqueueJob(
  client: ConnectedBusinessClient,
  input: {
    readonly scope: ExecutorScope
    readonly userId: string
    readonly request: ExecutorJobRequest
    readonly pools: ExecutorPools
    readonly now: Date
  },
): Promise<ExecutorJobRecord> {
  return withCapacity(client, async (tx) => {
    const scope = scopeWhere(input.scope)
    const limits = input.pools[input.request.queue]
    const queuedCount = await tx.executorJob.count({
      where: { ...scope, queue: input.request.queue, status: 'queued' },
    })
    if (queuedCount >= limits.maxQueued) throw new ExecutorError('EXECUTOR_QUEUE_FULL')
    const liveRows = await tx.executorJob.findMany({
      where: { ...scope, queue: input.request.queue, status: { in: ['queued', 'running'] } },
      select: {
        reservedCpuCores: true,
        reservedMemoryBytes: true,
        reservedTempDiskBytes: true,
        reservedGpuSlots: true,
        reservedGpuMemoryBytes: true,
      },
    })
    if (exceedsPool(sumReserved(liveRows), input.request.resources, limits)) {
      throw new ExecutorError('EXECUTOR_RESOURCE_EXHAUSTED')
    }
    const last = await tx.executorJob.findFirst({
      orderBy: { queueSeq: 'desc' },
      select: { queueSeq: true },
    })
    const queueSeq = (last === null ? 0 : numOf(last.queueSeq)) + 1
    const row = await tx.executorJob.create({
      data: createData({ ...input, queueSeq }),
    })
    return toJob(row)
  })
}

async function startJob(
  client: ConnectedBusinessClient,
  input: {
    readonly scope: ExecutorScope
    readonly jobId: string
    readonly pools: ExecutorPools
    readonly now: Date
  },
): Promise<ExecutorJobRecord> {
  return withCapacity(client, async (tx) => {
    const row = await tx.executorJob.findFirst({
      where: { id: input.jobId, ...scopeWhere(input.scope) },
    })
    if (row === null) throw new ExecutorError('EXECUTOR_JOB_NOT_FOUND')
    const job = toJob(row)
    if (job.status !== 'queued') throw new ExecutorError('EXECUTOR_JOB_STATE_CONFLICT')
    const limits = input.pools[job.queue]
    const running = await tx.executorJob.findMany({
      where: { ...scopeWhere(input.scope), queue: job.queue, status: 'running' },
      select: { heavy: true },
    })
    const runningHeavy = running.filter((item) => item.heavy === true).length
    if (running.length >= limits.maxActive || (job.heavy && runningHeavy >= limits.heavyMaxActive)) {
      throw new ExecutorError('EXECUTOR_CAPACITY_LIMITED')
    }
    const updated = await tx.executorJob.update({
      where: { id: job.id },
      data: { status: 'running', startedAt: input.now, updatedAt: input.now },
    })
    return toJob(updated)
  })
}

async function completeJob(
  client: ConnectedBusinessClient,
  input: { readonly scope: ExecutorScope; readonly jobId: string; readonly now: Date },
): Promise<ExecutorJobRecord> {
  return withCapacity(client, async (tx) => {
    const row = await tx.executorJob.findFirst({
      where: { id: input.jobId, ...scopeWhere(input.scope) },
    })
    if (row === null) throw new ExecutorError('EXECUTOR_JOB_NOT_FOUND')
    const job = toJob(row)
    if (job.status !== 'running') throw new ExecutorError('EXECUTOR_JOB_STATE_CONFLICT')
    const updated = await tx.executorJob.update({
      where: { id: job.id },
      data: releaseData('succeeded', input.now, null),
    })
    return toJob(updated)
  })
}

async function cancelJob(
  client: ConnectedBusinessClient,
  input: { readonly scope: ExecutorScope; readonly jobId: string; readonly now: Date },
): Promise<ExecutorJobRecord> {
  return withCapacity(client, async (tx) => {
    const row = await tx.executorJob.findFirst({
      where: { id: input.jobId, ...scopeWhere(input.scope) },
    })
    if (row === null) throw new ExecutorError('EXECUTOR_JOB_NOT_FOUND')
    const job = toJob(row)
    if (isTerminal(job.status)) return job
    const updated = await tx.executorJob.update({
      where: { id: job.id },
      data: releaseData('cancelled', input.now, null),
    })
    return toJob(updated)
  })
}

function connectExecutorStore(client: ConnectedBusinessClient): ExecutorStore {
  return {
    enqueue: (input) => enqueueJob(client, input),
    async list(scope) {
      const rows = await client.executorJob.findMany({
        where: scopeWhere(scope),
        orderBy: [{ queueSeq: 'asc' }],
      })
      return rows.map((row) => toJob(row))
    },
    async find(scope, jobId) {
      const row = await client.executorJob.findFirst({
        where: { id: jobId, ...scopeWhere(scope) },
      })
      return row === null ? null : toJob(row)
    },
    start: (input) => startJob(client, input),
    complete: (input) => completeJob(client, input),
    cancel: (input) => cancelJob(client, input),
    async disconnect() {
      await client.$disconnect().catch(() => undefined)
    },
  }
}

export async function connectExecutorDatabase(assetsUrl: string): Promise<ExecutorStore> {
  const client = await connectGeneratedClient('business', assetsUrl)
  return connectExecutorStore(client)
}
