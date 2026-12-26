import { Client } from 'pg'
import { startTestPostgres, type TestPostgres } from './container.mts'

const DEFAULT_OVERRIDE = 'OPTISENSUS_TEST_ADMIN_URL'
const LOCK_KEYS = [0x4f5054, 0x4953] as const
const DEFAULT_LOCK_TIMEOUT_MS = 120_000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function parseLoopback(override: string, envName: string): URL {
  let parsed: URL
  try {
    parsed = new URL(override)
  } catch {
    throw new Error(`${envName} 须为合法 URL`)
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(`${envName} 仅允许 postgres 协议`)
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`${envName} 仅允许本机回环地址`)
  }
  // The Postgres driver gives query parameters priority over the URL authority.
  if (['host', 'hostaddr', 'port'].some((key) => parsed.searchParams.has(key))) {
    throw new Error('共享测试库不能通过查询参数指定服务器或端口')
  }
  return parsed
}

function lockTimeoutMs(): number {
  const raw = process.env.OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS?.trim()
  if (!raw) return DEFAULT_LOCK_TIMEOUT_MS
  if (!/^\d+$/u.test(raw)) {
    throw new Error('OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS 须为正整数毫秒')
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < 100 || value > 600_000) {
    throw new Error('OPTISENSUS_TEST_ADMIN_LOCK_TIMEOUT_MS 须在 100-600000 之间')
  }
  return value
}

function isLockTimeout(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '55P03'
  )
}

async function acquireSharedLock(client: Client, envName: string, timeoutMs: number): Promise<void> {
  try {
    await client.connect()
    await client.query('SELECT set_config($1, $2, false)', ['lock_timeout', `${timeoutMs}ms`])
    await client.query('SELECT pg_advisory_lock($1::integer, $2::integer)', [...LOCK_KEYS])
  } catch (error) {
    await client.end().catch(() => undefined)
    if (isLockTimeout(error)) {
      throw new Error(`等待 ${envName} 共享测试库锁超时（${timeoutMs}ms），请串行运行使用该测试库的用例`, {
        cause: error,
      })
    }
    throw error
  }
}

export async function openTestPostgresWithOverride(
  envName: string = DEFAULT_OVERRIDE,
): Promise<TestPostgres> {
  const override = process.env[envName]
  if (override === undefined || override.length === 0) return startTestPostgres()
  const parsed = parseLoopback(override, envName)
  const timeoutMs = lockTimeoutMs()
  const client = new Client({ connectionString: override })
  await acquireSharedLock(client, envName, timeoutMs)
  let stopPromise: Promise<void> | undefined
  const stop = (): Promise<void> => {
    stopPromise ??= (async () => {
      try {
        await client.query('SELECT pg_advisory_unlock($1::integer, $2::integer)', [...LOCK_KEYS])
      } finally {
        await client.end()
      }
    })()
    return stopPromise
  }
  return {
    adminUrl: override,
    host: parsed.hostname === '[::1]' ? '::1' : parsed.hostname,
    port: Number(parsed.port || 5432),
    project: 'temp-loopback-pg',
    containerName: 'temp-loopback-pg',
    stop,
  }
}
