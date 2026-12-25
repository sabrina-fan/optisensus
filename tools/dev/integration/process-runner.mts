import { spawn, type ChildProcess } from 'node:child_process'
import { IntegrationError, redactSecrets } from './safety.mts'

const READY_POLL_MS = 120
const TAIL_LIMIT = 4000
const STOP_TIMEOUT_MS = 6000

export type StartMode = 'managed' | 'detached'

export type ServiceSpec = {
  name: string
  args: string[]
  cwd: string
  env: Record<string, string>
  ready?: () => Promise<boolean>
  readyLog?: string
  timeoutMs?: number
  secrets?: readonly string[]
}

export type ProcessStopResult = {
  pid: number
  wasRunning: boolean
  forced: boolean
  stopped: boolean
}

export type ManagedService = {
  name: string
  pid: number
  mode: StartMode
  tail: () => string
  stop: () => Promise<ProcessStopResult>
}

const PASS_ENV_KEYS = ['PATH', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL'] as const

function minimalEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { NODE_ENV: 'test' }
  for (const key of PASS_ENV_KEYS) {
    const value = process.env[key]
    if (value !== undefined && value.length > 0) env[key] = value
  }
  const requested = extra.NODE_ENV
  const nodeEnv = requested === 'production' || requested === 'development' ? requested : 'test'
  return { ...env, ...extra, NODE_ENV: nodeEnv }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function tailChunks(chunks: string[], secrets: readonly string[]): string {
  return redactSecrets(chunks.join('').slice(-TAIL_LIMIT).trim(), secrets)
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'EPERM'
  }
}

async function waitForProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true
    await delay(100)
  }
  return !isPidAlive(pid)
}

export async function terminateProcess(pid: number, timeoutMs = STOP_TIMEOUT_MS): Promise<ProcessStopResult> {
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    throw new IntegrationError('PROCESS_PID_INVALID', '拒绝操作非法的服务进程号')
  }
  if (!isPidAlive(pid)) return { pid, wasRunning: false, forced: false, stopped: true }
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    return { pid, wasRunning: false, forced: false, stopped: true }
  }
  if (await waitForProcessExit(pid, timeoutMs)) {
    return { pid, wasRunning: true, forced: false, stopped: true }
  }
  try {
    process.kill(pid, 'SIGKILL')
  } catch {
    // 进程可能在超时与强杀之间自行退出
  }
  if (await waitForProcessExit(pid, 2000)) {
    return { pid, wasRunning: true, forced: true, stopped: true }
  }
  throw new IntegrationError('PROCESS_STOP_FAILED', `服务进程 ${pid} 无法停止`)
}

type RunningChild = {
  child: ChildProcess
  state: { exited: boolean; exitCode: number | null; signal: string | null }
  chunks: string[]
}

function spawnService(spec: ServiceSpec, mode: StartMode): RunningChild {
  const chunks: string[] = []
  const state = { exited: false, exitCode: null as number | null, signal: null as string | null }
  const child: ChildProcess =
    mode === 'managed'
      ? spawn(process.execPath, spec.args, {
          cwd: spec.cwd,
          env: minimalEnv(spec.env),
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : spawn(process.execPath, spec.args, {
          cwd: spec.cwd,
          env: minimalEnv(spec.env),
          stdio: 'ignore',
          detached: true,
        })
  child.once('exit', (code, signal) => {
    state.exited = true
    state.exitCode = code
    state.signal = signal
  })
  child.once('error', () => {
    state.exited = true
  })
  if (mode === 'managed') {
    const collect = (chunk: Buffer) => {
      chunks.push(chunk.toString('utf8'))
      if (chunks.length > 80) chunks.splice(0, chunks.length - 40)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
  }
  return { child, state, chunks }
}

function exitedMessage(spec: ServiceSpec, running: RunningChild): string {
  const detail = tailChunks(running.chunks, spec.secrets ?? [])
  const code = running.state.exitCode ?? running.state.signal ?? 'unknown'
  return detail.length > 0
    ? `${spec.name} 启动失败（${code}）：${detail}`
    : `${spec.name} 启动失败（${code}）`
}

async function serviceReady(spec: ServiceSpec, running: RunningChild): Promise<boolean> {
  if (spec.ready !== undefined) return spec.ready()
  if (spec.readyLog !== undefined) return running.chunks.join('').includes(spec.readyLog)
  return true
}

async function waitUntilReady(spec: ServiceSpec, running: RunningChild): Promise<void> {
  const deadline = Date.now() + (spec.timeoutMs ?? 30_000)
  while (Date.now() < deadline) {
    if (running.state.exited) throw new IntegrationError('SERVICE_START_FAILED', exitedMessage(spec, running))
    try {
      if (await serviceReady(spec, running)) return
    } catch {
      // 服务仍在启动
    }
    await delay(READY_POLL_MS)
  }
  const detail = tailChunks(running.chunks, spec.secrets ?? [])
  if (!running.state.exited) await terminateProcess(running.child.pid ?? 0).catch(() => undefined)
  throw new IntegrationError(
    'SERVICE_START_TIMEOUT',
    detail.length > 0 ? `${spec.name} 启动超时：${detail}` : `${spec.name} 启动超时`,
  )
}

export async function startManagedService(
  spec: ServiceSpec,
  mode: StartMode = 'managed',
): Promise<ManagedService> {
  const running = spawnService(spec, mode)
  const pid = running.child.pid
  if (pid === undefined) {
    throw new IntegrationError('SERVICE_START_FAILED', `${spec.name} 未能创建进程`)
  }
  if (mode === 'detached') running.child.unref()
  await waitUntilReady(spec, running)
  return {
    name: spec.name,
    pid,
    mode,
    tail: () => tailChunks(running.chunks, spec.secrets ?? []),
    stop: () => terminateProcess(pid),
  }
}
