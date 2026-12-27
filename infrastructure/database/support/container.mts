import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { assertUnusedProject, bindFailure, BindConflict, failedPublication } from './bind.mts'
import { colimaPublication, probePublication } from './publication.mts'
import { setImmediate as yieldToSignals } from 'node:timers/promises'
import { Client } from 'pg'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { probeTransport, selectHostPort } from './transport.mts'
import { sanitizedEnv } from './env.mts'
import { connectionUrl } from '../src/urls.mts'

export { waitForPublishedPostgres } from './publication.mts'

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
      const message = `docker compose ${args[0]} 失败 (${signal ?? code}) 项目 ${project}: ${stderr.trim()}`
      if (args[0] === 'up' && code === 1 && !signal && env.TEST_POSTGRES_HOST_PORT) {
        const failure = bindFailure(project, Number(env.TEST_POSTGRES_HOST_PORT), stderr)
        if (failure) throw new BindConflict(message, failure)
      }
      throw new Error(message)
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

export async function verifyEndpoint(
  adminUrl: string,
  project: string,
  publication?: ReturnType<typeof colimaPublication>,
) {
  const port = Number(new URL(adminUrl).port)
  if ((await probePublication(() => probeTransport(port), publication)) === 'replace') return 'replace'
  // Never include authentication or SQL in the transport retry loop.
  await checkEndpoint(adminUrl, project)
  return 'ready'
}

async function checkEndpoint(adminUrl: string, project: string) {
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
      text: "SELECT current_setting('cluster_name') AS cluster, current_user AS role",
      query_timeout: Math.max(1, Math.ceil(deadline - performance.now())),
    }
    const { rows } = await client.query<{ cluster: string; role: string }>(probe)
    if (rows.length !== 1 || rows[0]?.cluster !== project || rows[0].role !== 'postgres') {
      throw new Error('测试 PostgreSQL 集群或角色不符')
    }
  } finally {
    await client.end()
  }
  if (socketError) throw socketError
}

const downArgs = ['down', '--volumes', '--remove-orphans', '--timeout', '5']
const downTimeout = 30_000
const pending = new Set<() => Promise<void>>()

let cancelling = false

function onSignal(signal: NodeJS.Signals): void {
  cancelling = true
  const code = signal === 'SIGINT' ? 130 : 143
  void Promise.allSettled(Array.from(pending, (stop) => stop())).then(() => process.exit(code))
}

function registerCleanup(
  project: string,
  env: NodeJS.ProcessEnv,
  cancelUp: () => void,
  guardCleanup: () => void,
) {
  let stopPromise: Promise<void> | undefined

  // Node cannot await pending promises in an exit listener.
  function onExit(): void {
    try {
      cancelUp()
      guardCleanup()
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
    stopPromise = Promise.resolve()
      .then(guardCleanup)
      .then(() => compose(project, downArgs, env, downTimeout))
      .then(unregister)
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

async function recoverBindFailure(
  error: BindConflict,
  stop: () => Promise<void>,
  failed: ReturnType<typeof failedPublication>,
  canReplace: boolean,
  port: number,
) {
  try {
    await stop()
    failed.verifyRemoved()
  } catch (cleanupError) {
    throw new AggregateError([error, cleanupError], '端口冲突且无法确认回收', { cause: error })
  }
  if (canReplace && !cancelling) return port
  throw error
}

async function newHostPort(project: string, previousPort?: number) {
  if (process.platform !== 'darwin') return undefined
  assertUnusedProject(project)
  return selectHostPort(previousPort)
}

async function startInstance(previousPort?: number): Promise<TestPostgres | number> {
  const project = 'optisensus-base002-' + randomUUID().slice(0, 8)
  const password = randomBytes(24).toString('hex')
  const hostPort = await newHostPort(project, previousPort)
  if (cancelling) throw new Error('测试 PostgreSQL 启动已取消')
  let failed: ReturnType<typeof failedPublication> | undefined
  const env = sanitizedEnv({ POSTGRES_PASSWORD: password, TEST_POSTGRES_HOST_PORT: hostPort?.toString() })
  let activeUp: ChildProcess | undefined
  let publication: ReturnType<typeof colimaPublication> | undefined
  const stop = registerCleanup(
    project,
    env,
    () => activeUp?.kill('SIGKILL'),
    () => (failed ?? publication)?.guardCleanup(),
  )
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
    if (hostPort !== undefined) assert.equal(port, hostPort, 'Colima 宿主端口与请求不一致')
    assert.notEqual(port, previousPort, 'Colima 重复发布了失效端口')
    if (process.platform === 'darwin' && previousPort === undefined) {
      publication = colimaPublication(project, port, stop, () => cancelling)
    }
    if ((await verifyEndpoint(adminUrl, project, publication)) === 'replace') return port
    return {
      adminUrl,
      host,
      port,
      project,
      containerName: `${project}-postgres-1`,
      stop,
    }
  } catch (error) {
    if (error instanceof BindConflict && hostPort !== undefined) {
      failed = failedPublication(project, hostPort, error.failure)
      return recoverBindFailure(error, stop, failed, previousPort === undefined, hostPort)
    }
    return failAfterCleanup(error, stop)
  }
}

export async function startTestPostgres(): Promise<TestPostgres> {
  assertLocalDockerContext()
  const first = await startInstance()
  if (typeof first !== 'number') return first
  await yieldToSignals()
  if (cancelling) throw new Error('测试 PostgreSQL 启动已取消')
  const replacement = await startInstance(first)
  assert.ok(typeof replacement !== 'number')
  return replacement
}
