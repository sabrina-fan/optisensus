import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const workerEntry = resolve(root, 'apps/api/dist/worker.js')
const READY_MARKER = '"event":"worker.ready"'

type WorkerExit = {
  readonly code: number | null
  readonly signal: NodeJS.Signals | null
  readonly timedOut: boolean
}

export type WorkerProcess = {
  readonly pid: number
  output(): string
  waitExit(timeoutMs?: number): Promise<WorkerExit>
  stop(options?: { signal?: NodeJS.Signals; timeoutMs?: number }): Promise<WorkerExit>
}

export async function waitFor<T>(
  probe: () => Promise<T | undefined | null | false> | T | undefined | null | false,
  options: { timeoutMs?: number; intervalMs?: number; label?: string } = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 15_000
  const intervalMs = options.intervalMs ?? 50
  const deadline = Date.now() + timeoutMs
  let last: unknown
  while (Date.now() < deadline) {
    try {
      const value = await probe()
      if (value) return value
    } catch (error) {
      last = error
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, intervalMs))
  }
  const detail = last instanceof Error ? `: ${last.message}` : ''
  throw new Error(`等待 ${options.label ?? '条件'} 超时${detail}`)
}

function exitPromise(child: ChildProcess): Promise<WorkerExit> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode, timedOut: false })
  }
  return once(child, 'exit').then(([code, signal]) => ({
    code: code as number | null,
    signal: signal as NodeJS.Signals | null,
    timedOut: false,
  }))
}

function withTimeout(exit: Promise<WorkerExit>, timeoutMs: number): Promise<WorkerExit> {
  return new Promise((resolveExit) => {
    const timer = setTimeout(() => resolveExit({ code: null, signal: null, timedOut: true }), timeoutMs)
    timer.unref()
    void exit.then((value) => {
      clearTimeout(timer)
      resolveExit(value)
    })
  })
}

function childGone(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null
}

function killQuietly(child: ChildProcess, signal: NodeJS.Signals): void {
  if (childGone(child)) return
  try {
    child.kill(signal)
  } catch {
    // 进程已经退出
  }
}

async function stopChild(
  child: ChildProcess,
  exited: Promise<WorkerExit>,
  options: { signal?: NodeJS.Signals; timeoutMs?: number },
): Promise<WorkerExit> {
  killQuietly(child, options.signal ?? 'SIGTERM')
  const result = await withTimeout(exited, options.timeoutMs ?? 10_000)
  if (!result.timedOut || childGone(child)) return result
  killQuietly(child, 'SIGKILL')
  return withTimeout(exited, 2000)
}

async function waitForReady(
  child: ChildProcess,
  exited: Promise<WorkerExit>,
  output: () => string,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (output().includes(READY_MARKER)) return
    const early = await Promise.race([
      exited,
      new Promise<undefined>((resolveDelay) => setTimeout(() => resolveDelay(undefined), 50)),
    ])
    if (early !== undefined) {
      throw new Error(
        `Worker 启动失败（code=${String(early.code)} signal=${String(early.signal)}）：${output().trim()}`,
      )
    }
  }
  killQuietly(child, 'SIGKILL')
  throw new Error(`Worker 启动超时：${output().trim()}`)
}

export async function startWorkerProcess(input: {
  readonly env: Record<string, string>
  readonly readyTimeoutMs?: number
}): Promise<WorkerProcess> {
  const child = spawn(process.execPath, ['--conditions=production', workerEntry], {
    cwd: root,
    env: { ...process.env, ...input.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let text = ''
  const collect = (chunk: Buffer) => {
    text += chunk.toString('utf8')
  }
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)
  const exited = exitPromise(child)
  const pid = child.pid
  if (pid === undefined) throw new Error('Worker 进程未能创建')
  await waitForReady(child, exited, () => text, input.readyTimeoutMs ?? 15_000)
  return {
    pid,
    output: () => text,
    waitExit: (waitMs = 10_000) => withTimeout(exited, waitMs),
    stop: (options = {}) => stopChild(child, exited, options),
  }
}
