import { randomBytes } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'
import { renderFail } from './errors.ts'
import { SANDBOX_LIMITS, resolveSandboxRuntimeConfig, type SandboxRuntimeConfig } from './sandbox-config.ts'
import type { WorkerResourceLimits } from './worker-ledger.ts'

type Env = Readonly<Record<string, string | undefined>>

const MAX_SOCKET_PATH_BYTES = 100
const MAX_OUTPUT_LIMIT = 512 * 1024 * 1024

export type WorkerClientConfig = {
  socketPath: string
  connectTimeoutMs: number
}

export type RenderWorkerConfig = {
  readonly sandbox: SandboxRuntimeConfig
  readonly socketPath: string
  readonly workRoot: string
  readonly instance: string
  readonly limits: WorkerResourceLimits
  readonly jobTempDiskBytes: number
  readonly maxTimeoutMs: number
  readonly maxOutputBytes: number
  readonly leaseMs: number
  readonly heartbeatMs: number
  readonly diskCheckIntervalMs: number
  readonly reapIntervalMs: number
  readonly shutdownGraceMs: number
  readonly allowShell: boolean
}

function nonEmpty(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function configFail(key: string, message: string): never {
  return renderFail('RENDER_SANDBOX_UNAVAILABLE', message, `CONFIG:${key}`)
}

function integerValue(env: Env, key: string, fallback: number, minimum: number, maximum: number): number {
  const raw = nonEmpty(env[key])
  if (raw === undefined) return fallback
  if (!/^\d+$/u.test(raw)) configFail(key, '渲染工作进程配置不合法')
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    configFail(key, '渲染工作进程配置超出允许范围')
  }
  return value
}

function pathValue(env: Env, key: string, required: boolean, label: string): string | undefined {
  const raw = nonEmpty(env[key])
  if (raw === undefined) {
    if (required) configFail(key, `${label}未配置`)
    return undefined
  }
  if (!isAbsolute(raw) || /[\0\r\n]/u.test(raw) || Buffer.byteLength(raw, 'utf8') > MAX_SOCKET_PATH_BYTES) {
    configFail(key, `${label}配置不合法`)
  }
  return resolve(raw)
}

export function resolveWorkerClientConfig(env: Env = process.env): WorkerClientConfig {
  const socketPath = pathValue(env, 'OPTISENSUS_RENDER_WORKER_SOCKET', true, '渲染工作进程套接字')
  if (socketPath === undefined) {
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程套接字未配置', 'WORKER_SOCKET:missing')
  }
  return {
    socketPath,
    connectTimeoutMs: integerValue(env, 'OPTISENSUS_RENDER_WORKER_CONNECT_TIMEOUT_MS', 5_000, 100, 60_000),
  }
}

function workerWorkRoot(env: Env): string {
  const raw = nonEmpty(env.OPTISENSUS_RENDER_WORK_ROOT)
  if (raw === undefined) configFail('OPTISENSUS_RENDER_WORK_ROOT', '渲染工作根目录未配置')
  if (!isAbsolute(raw) || /[\0\r\n]/u.test(raw))
    configFail('OPTISENSUS_RENDER_WORK_ROOT', '渲染工作根目录不合法')
  return resolve(raw)
}

function workerSocketPath(env: Env): string {
  const socket = pathValue(env, 'OPTISENSUS_RENDER_WORKER_SOCKET', true, '渲染工作进程套接字')
  if (socket === undefined) {
    return renderFail('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程套接字未配置', 'WORKER_SOCKET:missing')
  }
  return socket
}

function allowShell(env: Env): boolean {
  const raw = env.OPTISENSUS_RENDER_WORKER_ALLOW_SHELL?.trim()
  if (raw === undefined || raw.length === 0 || raw === '0') return false
  if (raw !== '1') configFail('OPTISENSUS_RENDER_WORKER_ALLOW_SHELL', '渲染工作进程 shell 开关配置不合法')
  if (env.NODE_ENV === 'production') {
    configFail('OPTISENSUS_RENDER_WORKER_ALLOW_SHELL', '生产环境禁止渲染工作进程启用 shell')
  }
  return true
}

function workerLimits(env: Env, maxConcurrency: number): WorkerResourceLimits {
  return {
    maxConcurrency,
    totalMemoryBytes: integerValue(
      env,
      'OPTISENSUS_RENDER_WORKER_MEMORY_BYTES',
      maxConcurrency * SANDBOX_LIMITS.memoryBytes,
      1,
      Number.MAX_SAFE_INTEGER,
    ),
    totalTmpfsBytes: integerValue(
      env,
      'OPTISENSUS_RENDER_WORKER_TMPFS_BYTES',
      maxConcurrency * SANDBOX_LIMITS.tmpfsBytes,
      1,
      Number.MAX_SAFE_INTEGER,
    ),
    totalTempDiskBytes: integerValue(
      env,
      'OPTISENSUS_RENDER_WORKER_TEMP_DISK_BYTES',
      maxConcurrency * SANDBOX_LIMITS.tempDiskBytes,
      1,
      Number.MAX_SAFE_INTEGER,
    ),
  }
}

function workerTiming(env: Env, leaseMs: number) {
  return {
    heartbeatMs: Math.max(250, Math.floor(leaseMs / 3)),
    diskCheckIntervalMs: integerValue(env, 'OPTISENSUS_RENDER_WORKER_DISK_CHECK_INTERVAL_MS', 250, 1, 60_000),
    reapIntervalMs: integerValue(env, 'OPTISENSUS_RENDER_WORKER_REAP_INTERVAL_MS', 60_000, 100, 3_600_000),
    shutdownGraceMs: integerValue(env, 'OPTISENSUS_RENDER_WORKER_SHUTDOWN_GRACE_MS', 5_000, 0, 60_000),
  }
}

export function resolveRenderWorkerConfig(env: Env = process.env): RenderWorkerConfig {
  const sandbox = resolveSandboxRuntimeConfig(env)
  if (sandbox.driver !== 'docker') {
    return renderFail(
      'RENDER_SANDBOX_UNAVAILABLE',
      '渲染工作进程仅支持容器沙箱驱动',
      'SANDBOX_DRIVER:worker-requires-docker',
    )
  }
  const workRoot = workerWorkRoot(env)
  const socketPath = workerSocketPath(env)
  const maxConcurrency = integerValue(env, 'OPTISENSUS_RENDER_WORKER_MAX_CONCURRENCY', 2, 1, 64)
  const leaseMs = integerValue(env, 'OPTISENSUS_RENDER_WORKER_LEASE_MS', 15_000, 1_000, 600_000)
  return {
    sandbox,
    socketPath,
    workRoot,
    instance: randomBytes(8).toString('hex'),
    limits: workerLimits(env, maxConcurrency),
    jobTempDiskBytes: integerValue(
      env,
      'OPTISENSUS_RENDER_WORKER_JOB_TEMP_DISK_BYTES',
      SANDBOX_LIMITS.tempDiskBytes,
      1,
      Number.MAX_SAFE_INTEGER,
    ),
    maxTimeoutMs: integerValue(env, 'OPTISENSUS_RENDER_WORKER_MAX_TIMEOUT_MS', 600_000, 1_000, 86_400_000),
    maxOutputBytes: integerValue(
      env,
      'OPTISENSUS_RENDER_WORKER_MAX_OUTPUT_BYTES',
      MAX_OUTPUT_LIMIT,
      1,
      MAX_OUTPUT_LIMIT,
    ),
    leaseMs,
    ...workerTiming(env, leaseMs),
    allowShell: allowShell(env),
  }
}
