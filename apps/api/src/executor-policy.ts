export type ExecutorQueue = 'render' | 'browser' | 'model'

export const EXECUTOR_QUEUES: readonly ExecutorQueue[] = ['render', 'browser', 'model']

type ExecutorPoolLimits = {
  readonly maxActive: number
  readonly maxQueued: number
  readonly heavyMaxActive: number
  readonly cpuCores: number
  readonly memoryBytes: number
  readonly tempDiskBytes: number
  readonly gpuSlots: number
  readonly gpuMemoryBytes: number
}

export type ExecutorPools = Readonly<Record<ExecutorQueue, ExecutorPoolLimits>>

export type ExecutorResources = {
  readonly cpuCores: number
  readonly memoryBytes: number
  readonly tempDiskBytes: number
  readonly gpuSlots: number
  readonly gpuMemoryBytes: number
}

export type ExecutorJobRequest = {
  readonly queue: ExecutorQueue
  readonly heavy: boolean
  readonly resources: ExecutorResources
}

export type ExecutorErrorCode =
  | 'INVALID_INPUT'
  | 'EXECUTOR_JOB_NOT_FOUND'
  | 'EXECUTOR_JOB_STATE_CONFLICT'
  | 'EXECUTOR_QUEUE_FULL'
  | 'EXECUTOR_CAPACITY_LIMITED'
  | 'EXECUTOR_RESOURCE_EXHAUSTED'

export const EXECUTOR_FAILURES: Readonly<
  Record<ExecutorErrorCode, { readonly status: number; readonly message: string }>
> = {
  INVALID_INPUT: { status: 400, message: '请求参数不合法' },
  EXECUTOR_JOB_NOT_FOUND: { status: 404, message: '执行任务不存在或无权访问' },
  EXECUTOR_JOB_STATE_CONFLICT: { status: 409, message: '执行任务当前状态不允许该操作' },
  EXECUTOR_QUEUE_FULL: { status: 429, message: '执行队列已满' },
  EXECUTOR_CAPACITY_LIMITED: { status: 429, message: '执行器并发已达上限' },
  EXECUTOR_RESOURCE_EXHAUSTED: { status: 429, message: '执行器资源池余量不足' },
}

export class ExecutorError extends Error {
  override readonly name = 'ExecutorError'
  readonly code: ExecutorErrorCode

  constructor(code: ExecutorErrorCode) {
    super(EXECUTOR_FAILURES[code].message)
    this.code = code
  }
}

export const DEFAULT_EXECUTOR_POOLS: ExecutorPools = {
  render: {
    maxActive: 1,
    maxQueued: 4,
    heavyMaxActive: 1,
    cpuCores: 4,
    memoryBytes: 4 * 1024 ** 3,
    tempDiskBytes: 8 * 1024 ** 3,
    gpuSlots: 0,
    gpuMemoryBytes: 0,
  },
  browser: {
    maxActive: 2,
    maxQueued: 4,
    heavyMaxActive: 1,
    cpuCores: 4,
    memoryBytes: 4 * 1024 ** 3,
    tempDiskBytes: 2 * 1024 ** 3,
    gpuSlots: 0,
    gpuMemoryBytes: 0,
  },
  model: {
    maxActive: 1,
    maxQueued: 4,
    heavyMaxActive: 1,
    cpuCores: 4,
    memoryBytes: 8 * 1024 ** 3,
    tempDiskBytes: 4 * 1024 ** 3,
    gpuSlots: 1,
    gpuMemoryBytes: 8 * 1024 ** 3,
  },
}

const POOL_KEYS = [
  'maxActive',
  'maxQueued',
  'heavyMaxActive',
  'cpuCores',
  'memoryBytes',
  'tempDiskBytes',
  'gpuSlots',
  'gpuMemoryBytes',
] as const

type PoolKey = (typeof POOL_KEYS)[number]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isQueue(value: unknown): value is ExecutorQueue {
  return value === 'render' || value === 'browser' || value === 'model'
}

function intInRange(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

function assertKnownKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`${label} 含未知字段 ${key}`)
  }
}

function mergePool(
  base: ExecutorPoolLimits,
  value: Record<string, unknown>,
  label: string,
): Record<PoolKey, number> {
  const result: Record<PoolKey, number> = { ...base }
  for (const key of POOL_KEYS) {
    if (!Object.hasOwn(value, key)) continue
    const raw = value[key]
    const min = key === 'gpuSlots' || key === 'gpuMemoryBytes' ? 0 : 1
    if (!intInRange(raw, min)) throw new Error(`${label}.${key} 须为不小于 ${min} 的整数`)
    result[key] = raw
  }
  return result
}

function assertPoolConsistent(pool: ExecutorPoolLimits, label: string): void {
  if (pool.heavyMaxActive > pool.maxActive) {
    throw new Error(`${label}.heavyMaxActive 不得大于 maxActive`)
  }
  if (pool.gpuMemoryBytes > 0 && pool.gpuSlots === 0) {
    throw new Error(`${label} 启用 GPU 显存时 gpuSlots 须大于 0`)
  }
}

function parsePool(value: unknown, base: ExecutorPoolLimits, label: string): ExecutorPoolLimits {
  if (!isRecord(value)) throw new Error(`${label} 须为对象`)
  assertKnownKeys(value, POOL_KEYS, label)
  const result = mergePool(base, value, label)
  assertPoolConsistent(result, label)
  return result
}

export function parseExecutorPools(raw: string | undefined): ExecutorPools {
  if (raw === undefined || raw.trim().length === 0) return DEFAULT_EXECUTOR_POOLS
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    throw new Error('OPTISENSUS_EXECUTOR_POOLS 须为 JSON 对象')
  }
  if (!isRecord(parsed)) throw new Error('OPTISENSUS_EXECUTOR_POOLS 须为 JSON 对象')
  for (const key of Object.keys(parsed)) {
    if (!isQueue(key)) throw new Error(`OPTISENSUS_EXECUTOR_POOLS 含未知队列 ${key}`)
  }
  const poolOf = (queue: ExecutorQueue): ExecutorPoolLimits => {
    const value = parsed[queue]
    return value === undefined
      ? DEFAULT_EXECUTOR_POOLS[queue]
      : parsePool(value, DEFAULT_EXECUTOR_POOLS[queue], queue)
  }
  return { render: poolOf('render'), browser: poolOf('browser'), model: poolOf('model') }
}

const RESOURCE_REQUIRED = ['cpuCores', 'memoryBytes', 'tempDiskBytes'] as const
const RESOURCE_OPTIONAL = ['gpuSlots', 'gpuMemoryBytes'] as const
const RESOURCE_KEYS: readonly string[] = [...RESOURCE_REQUIRED, ...RESOURCE_OPTIONAL]

function hasResourceKeys(value: Record<string, unknown>): boolean {
  if (Object.keys(value).some((key) => !RESOURCE_KEYS.includes(key))) return false
  return RESOURCE_REQUIRED.every((key) => Object.hasOwn(value, key))
}

function validResourceValues(input: {
  readonly cpuCores: unknown
  readonly memoryBytes: unknown
  readonly tempDiskBytes: unknown
  readonly gpuSlots: unknown
  readonly gpuMemoryBytes: unknown
}): input is ExecutorResources {
  if (!intInRange(input.cpuCores, 1)) return false
  if (!intInRange(input.memoryBytes, 1)) return false
  if (!intInRange(input.tempDiskBytes, 1)) return false
  if (!intInRange(input.gpuSlots, 0) || !intInRange(input.gpuMemoryBytes, 0)) return false
  return input.gpuMemoryBytes === 0 || input.gpuSlots > 0
}

function parseResources(value: unknown): ExecutorResources {
  if (!isRecord(value) || !hasResourceKeys(value)) throw new ExecutorError('INVALID_INPUT')
  const candidate = {
    cpuCores: value.cpuCores,
    memoryBytes: value.memoryBytes,
    tempDiskBytes: value.tempDiskBytes,
    gpuSlots: value.gpuSlots ?? 0,
    gpuMemoryBytes: value.gpuMemoryBytes ?? 0,
  }
  if (!validResourceValues(candidate)) throw new ExecutorError('INVALID_INPUT')
  return candidate
}

export function parseExecutorJobRequest(value: unknown): ExecutorJobRequest {
  if (!isRecord(value)) throw new ExecutorError('INVALID_INPUT')
  const allowed = new Set(['queue', 'heavy', 'resources'])
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new ExecutorError('INVALID_INPUT')
  if (!isQueue(value.queue)) throw new ExecutorError('INVALID_INPUT')
  if (value.heavy !== undefined && typeof value.heavy !== 'boolean') {
    throw new ExecutorError('INVALID_INPUT')
  }
  return {
    queue: value.queue,
    heavy: value.heavy ?? false,
    resources: parseResources(value.resources),
  }
}
