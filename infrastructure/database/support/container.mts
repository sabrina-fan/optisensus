import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as backoff } from 'node:timers/promises'
import { Client } from 'pg'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sanitizedEnv } from './env.mts'
import { connectionUrl } from '../src/urls.mts'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const composeFile = resolve(packageRoot, 'support/compose.test.yaml')
const DOCKER_CONTEXT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/u

export function resolveTestDockerContext(platform: NodeJS.Platform, configured: string | undefined): string {
  if (platform === 'darwin') return 'colima-optisensus'
  const context = configured?.trim() || 'default'
  if (!DOCKER_CONTEXT_NAME.test(context)) {
    throw new Error(`无效的 Docker 上下文名称: ${context}`)
  }
  return context
}

let selectedContext: string | undefined

function currentDockerContext(): string {
  if (process.platform === 'darwin') return resolveTestDockerContext(process.platform, undefined)
  const configured = execFileSync('docker', ['context', 'show'], {
    encoding: 'utf8',
    timeout: 8000,
    env: sanitizedEnv(),
  }).trim()
  return resolveTestDockerContext(process.platform, configured)
}

function testDockerContext(): string {
  selectedContext ??= currentDockerContext()
  return selectedContext
}

export type TestPostgres = {
  adminUrl: string
  host: string
  port: number
  project: string
  containerName: string
  stop(): Promise<void>
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function assertLocalDockerContext(): void {
  const context = testDockerContext()
  const endpoint = execFileSync(
    'docker',
    ['context', 'inspect', context, '--format', '{{.Endpoints.docker.Host}}'],
    {
      encoding: 'utf8',
      timeout: 8000,
      env: sanitizedEnv(),
    },
  ).trim()
  assert.match(endpoint, /^(unix|npipe):\/\//, '只允许本地 Docker 套接字，拒绝远程主机')
}

function composeArgs(project: string): string[] {
  return [
    '--context',
    testDockerContext(),
    'compose',
    '--project-name',
    project,
    '--project-directory',
    packageRoot,
    '-f',
    composeFile,
  ]
}

async function compose(
  project: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeout: number,
  onSpawn?: (child: ChildProcess) => void,
) {
  const child = spawn('docker', [...composeArgs(project), ...args], {
    cwd: packageRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  onSpawn?.(child)
  const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
  })
  try {
    await once(child, 'close')
    const { exitCode: code, signalCode: signal } = child
    if (code !== 0) {
      throw new Error(`docker compose ${args[0]} 失败 (${signal ?? code}) 项目 ${project}: ${stderr.trim()}`)
    }
    return stdout.trim()
  } finally {
    clearTimeout(timer)
  }
}

function parsePublishedPort(output: string): number {
  const match = /^127\.0\.0\.1:(\d+)$/.exec(output.split(/\r?\n/)[0]?.trim() ?? '')
  assert.ok(match, `需要绑定到 127.0.0.1 的随机端口，实际 ${output}`)
  const port = Number(match[1])
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535 && port !== 5432, `端口无效 ${port}`)
  return port
}

async function failAfterCleanup(primary: unknown, stop: () => Promise<void>): Promise<never> {
  try {
    await stop()
  } catch (cleanupError) {
    throw new AggregateError(
      [primary, cleanupError],
      `启动失败且清理失败：${messageOf(primary)}；${messageOf(cleanupError)}`,
      { cause: primary },
    )
  }
  throw primary
}

// Compose checks TCP inside the guest. Colima may still be publishing the loopback port.
// Retry only the read-only startup probe. Never replay migration or application queries.
function isStartingUp(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if ('code' in error) return ['ECONNREFUSED', 'ECONNRESET', '57P03'].includes(String(error.code))
  // pg reports EOF before authentication as a plain Error without an operating system error code.
  return error.message === 'Connection terminated unexpectedly'
}

export async function waitForPublishedPostgres(
  connect: () => Promise<void>,
  delay: (ms: number) => Promise<void> = backoff,
): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await connect()
    } catch (error) {
      if (attempt >= 7 || !isStartingUp(error)) throw error
      await delay(40 * 2 ** attempt)
    }
  }
}

async function checkEndpoint(adminUrl: string) {
  const timeout = 2000
  const deadline = performance.now() + timeout
  const client = new Client({ connectionString: adminUrl, connectionTimeoutMillis: timeout })
  // After authentication pg also emits socket failures on the client, even during a query.
  let socketError: Error | undefined
  client.on('error', (error) => {
    socketError ??= error
  })
  try {
    await client.connect()
    const probe = {
      text: 'SELECT 1 AS ready',
      query_timeout: Math.max(1, Math.ceil(deadline - performance.now())),
    }
    const result = await client.query<{ ready: number }>(probe)
    assert.equal(result.rows[0]?.ready, 1, 'PostgreSQL 启动探测未返回预期结果')
  } finally {
    await client.end()
  }
  if (socketError) throw socketError
}

const downArgs = ['down', '--volumes', '--remove-orphans', '--timeout', '5']
const downTimeout = 30_000
const pending = new Set<() => Promise<void>>()

function onSignal(signal: NodeJS.Signals): void {
  const code = signal === 'SIGINT' ? 130 : 143
  void Promise.allSettled(Array.from(pending, (stop) => stop())).then(() => process.exit(code))
}

function registerCleanup(project: string, env: NodeJS.ProcessEnv, cancelUp: () => void) {
  let stopPromise: Promise<void> | undefined

  // Node cannot await pending promises in an exit listener.
  function onExit(): void {
    try {
      cancelUp()
      execFileSync('docker', [...composeArgs(project), ...downArgs], {
        cwd: packageRoot,
        env,
        timeout: downTimeout,
        killSignal: 'SIGKILL',
        stdio: 'ignore',
      })
    } catch {
      process.stderr.write(`测试 PostgreSQL 退出清理失败，项目 ${project}\n`)
    }
  }

  function unregister(): void {
    process.off('exit', onExit)
    pending.delete(stop)
    if (pending.size === 0) {
      process.off('SIGINT', onSignal)
      process.off('SIGTERM', onSignal)
    }
  }

  function stop(): Promise<void> {
    if (stopPromise) return stopPromise
    cancelUp()
    stopPromise = compose(project, downArgs, env, downTimeout).then(unregister)
    return stopPromise
  }

  if (pending.size === 0) {
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)
  }
  pending.add(stop)
  process.once('exit', onExit)
  return stop
}

export async function startTestPostgres(): Promise<TestPostgres> {
  assertLocalDockerContext()
  const project = 'optisensus-base002-' + randomUUID().slice(0, 8)
  const password = randomBytes(24).toString('hex')
  const env = sanitizedEnv({ POSTGRES_PASSWORD: password })
  let activeUp: ChildProcess | undefined
  const stop = registerCleanup(project, env, () => activeUp?.kill('SIGKILL'))
  try {
    await compose(project, ['up', '-d', '--wait', '--wait-timeout', '90'], env, 120000, (child) => {
      activeUp = child
    })
    activeUp = undefined
    const endpointOutput = await compose(project, ['port', 'postgres', '5432'], env, 30000)
    const port = parsePublishedPort(endpointOutput)
    const host = '127.0.0.1'
    const adminUrl = connectionUrl(`postgresql://${host}:${port}`, {
      username: 'postgres',
      password,
      database: 'postgres',
    })
    await waitForPublishedPostgres(() => checkEndpoint(adminUrl))
    return {
      adminUrl,
      host,
      port,
      project,
      containerName: `${project}-postgres-1`,
      stop,
    }
  } catch (error) {
    return failAfterCleanup(error, stop)
  }
}
