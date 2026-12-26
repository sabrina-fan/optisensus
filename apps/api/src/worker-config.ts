import { randomUUID } from 'node:crypto'
import { hostname } from 'node:os'

export const WORKER_CONFIG = Symbol('OPTISENSUS_WORKER_CONFIG')

export type WorkerConfig = {
  readonly workerId: string
  readonly pollIntervalMs: number
  readonly leaseMs: number
  readonly rebindIntervalMs: number
  readonly shutdownGraceMs: number
  readonly taskLimit: number
  readonly outboxLimit: number
  readonly taskConcurrency: number
  readonly outboxConcurrency: number
}

type Env = Readonly<Record<string, string | undefined>>

function integerValue(env: Env, name: string, fallback: number, minimum: number, maximum: number): number {
  const raw = env[name]?.trim()
  if (raw === undefined || raw.length === 0) return fallback
  if (!/^\d+$/u.test(raw)) throw new Error(`配置错误 ${name}: 须为 ${minimum}-${maximum} 的整数`)
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`配置错误 ${name}: 须为 ${minimum}-${maximum} 的整数`)
  }
  return value
}

function defaultWorkerId(): string {
  const host = hostname()
    .toLowerCase()
    .replace(/[^A-Za-z0-9._:-]+/gu, '-')
    .slice(0, 48)
  return `worker-${host}-${process.pid}-${randomUUID().slice(0, 8)}`
}

function workerIdValue(env: Env): string {
  const raw = env.OPTISENSUS_WORKER_ID?.trim()
  if (raw === undefined || raw.length === 0) return defaultWorkerId()
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(raw)) {
    throw new Error('配置错误 OPTISENSUS_WORKER_ID: 须为 1-128 字符且不含空白')
  }
  return raw
}

export function resolveWorkerConfig(env: Env = process.env): WorkerConfig {
  return {
    workerId: workerIdValue(env),
    pollIntervalMs: integerValue(env, 'OPTISENSUS_WORKER_POLL_INTERVAL_MS', 1000, 10, 60_000),
    leaseMs: integerValue(env, 'OPTISENSUS_WORKER_LEASE_MS', 30_000, 100, 600_000),
    rebindIntervalMs: integerValue(env, 'OPTISENSUS_WORKER_REBIND_INTERVAL_MS', 30_000, 10, 3_600_000),
    shutdownGraceMs: integerValue(env, 'OPTISENSUS_WORKER_SHUTDOWN_GRACE_MS', 5000, 0, 60_000),
    taskLimit: integerValue(env, 'OPTISENSUS_WORKER_TASK_LIMIT', 25, 1, 100),
    outboxLimit: integerValue(env, 'OPTISENSUS_WORKER_OUTBOX_LIMIT', 25, 1, 100),
    taskConcurrency: integerValue(env, 'OPTISENSUS_WORKER_TASK_CONCURRENCY', 4, 1, 100),
    outboxConcurrency: integerValue(env, 'OPTISENSUS_WORKER_OUTBOX_CONCURRENCY', 4, 1, 100),
  }
}
