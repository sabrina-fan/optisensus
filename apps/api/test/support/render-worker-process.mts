import { spawn, type ChildProcess } from 'node:child_process'
import { connect, type Socket } from 'node:net'
import { join } from 'node:path'
import { FAKE_IMAGE, WORKER_MAIN } from './render-worker-harness.mts'

function workerParentEnv(
  workRoot: string,
  script: string,
  extra: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: workRoot,
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: FAKE_IMAGE,
    OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: 'worker-test-context',
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
    OPTISENSUS_RENDER_WORK_ROOT: workRoot,
    OPTISENSUS_RENDER_WORKER_SOCKET: join(workRoot, 'worker.sock'),
    ...extra,
  }
}

export type WorkerProcess = {
  child: ChildProcess
  workRoot: string
  socketPath: string
  ready: Promise<void>
  stop(signal?: NodeJS.Signals): Promise<void>
}

function isReadyLine(line: string): boolean {
  try {
    const parsed = JSON.parse(line) as unknown
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { event?: unknown }).event === 'render-worker.ready'
    )
  } catch {
    return false
  }
}

function waitForWorkerReady(child: ChildProcess, stderr: () => string): Promise<void> {
  return new Promise<void>((resolveReady, rejectReady) => {
    let settled = false
    let stdout = ''
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      rejectReady(new Error(`worker startup timeout: ${stderr()}`))
    }, 10_000)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
      if (settled || !stdout.includes('\n')) return
      if (!isReadyLine(stdout.split('\n')[0] ?? '')) return
      settled = true
      clearTimeout(timer)
      resolveReady()
    })
    child.once('exit', (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      rejectReady(new Error(`worker exited before ready: ${String(code)} ${String(signal)} ${stderr()}`))
    })
  })
}

async function stopWorkerChild(child: ChildProcess, signal: NodeJS.Signals): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()))
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<void>((resolveTimeout) => {
    timer = setTimeout(resolveTimeout, 5_000)
    timer.unref?.()
  })
  child.kill(signal)
  await Promise.race([exited, timeout])
  if (timer !== undefined) clearTimeout(timer)
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
}

export function startWorker(
  workRoot: string,
  script: string,
  extraEnv: Record<string, string | undefined> = {},
  socketName = 'worker.sock',
  identity?: { uid: number; gid: number },
): WorkerProcess {
  const socketPath = join(workRoot, socketName)
  const env = workerParentEnv(workRoot, script, {
    OPTISENSUS_RENDER_WORKER_SOCKET: socketPath,
    ...extraEnv,
  })
  const childEnv: NodeJS.ProcessEnv = { NODE_ENV: 'production' }
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) childEnv[key] = value
  }
  const child = spawn(process.execPath, [WORKER_MAIN], {
    ...identity,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8')
  })
  return {
    child,
    workRoot,
    socketPath,
    ready: waitForWorkerReady(child, () => stderr),
    stop: (signal = 'SIGTERM') => stopWorkerChild(child, signal),
  }
}

type Frame = Record<string, unknown> & { type: string; requestId?: string }

export type RawClient = {
  send(message: unknown): void
  sendRaw(line: string): void
  frames: Frame[]
  waitFor(predicate: (frame: Frame) => boolean, timeoutMs?: number): Promise<Frame>
  closed: Promise<void>
  destroy(): void
}

type Waiter = {
  predicate: (frame: Frame) => boolean
  resolve: (frame: Frame) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

type RawState = {
  socket: Socket
  frames: Frame[]
  waiters: Waiter[]
  buffer: Buffer
  closed: Promise<void>
  resolveClosed: () => void
}

function createRawState(socket: Socket): RawState {
  let resolveClosed: () => void = () => undefined
  const closed = new Promise<void>((resolve) => {
    resolveClosed = resolve
  })
  return { socket, frames: [], waiters: [], buffer: Buffer.alloc(0), closed, resolveClosed }
}

function rejectWaiters(state: RawState): void {
  for (const waiter of state.waiters.splice(0)) {
    clearTimeout(waiter.timer)
    waiter.reject(new Error('worker socket closed'))
  }
}

function resolveMatchingWaiters(state: RawState, frame: Frame): void {
  for (let index = state.waiters.length - 1; index >= 0; index -= 1) {
    const waiter = state.waiters[index]!
    if (!waiter.predicate(frame)) continue
    state.waiters.splice(index, 1)
    clearTimeout(waiter.timer)
    waiter.resolve(frame)
  }
}

function handleRawChunk(state: RawState, chunk: Buffer): void {
  state.buffer = state.buffer.length === 0 ? chunk : Buffer.concat([state.buffer, chunk])
  for (;;) {
    const newline = state.buffer.indexOf(0x0a)
    if (newline === -1) return
    const line = state.buffer.subarray(0, newline).toString('utf8')
    state.buffer = state.buffer.subarray(newline + 1)
    if (line.length === 0) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(line) as unknown
    } catch {
      continue
    }
    if (typeof parsed !== 'object' || parsed === null) continue
    const frame = parsed as Frame
    state.frames.push(frame)
    resolveMatchingWaiters(state, frame)
  }
}

function waitForFrame(
  state: RawState,
  predicate: (frame: Frame) => boolean,
  timeoutMs = 5_000,
): Promise<Frame> {
  const existing = state.frames.find(predicate)
  if (existing !== undefined) return Promise.resolve(existing)
  return new Promise<Frame>((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = state.waiters.findIndex((entry) => entry.timer === timer)
      if (index !== -1) state.waiters.splice(index, 1)
      reject(new Error('timed out waiting for worker frame'))
    }, timeoutMs)
    state.waiters.push({ predicate, resolve, reject, timer })
  })
}

function rawClientOf(state: RawState): RawClient {
  return {
    frames: state.frames,
    closed: state.closed,
    send(message) {
      state.socket.write(`${JSON.stringify(message)}\n`)
    },
    sendRaw(line) {
      state.socket.write(line)
    },
    waitFor(predicate, timeoutMs) {
      return waitForFrame(state, predicate, timeoutMs)
    },
    destroy() {
      state.socket.destroy()
    },
  }
}

export function connectRaw(socketPath: string): Promise<RawClient> {
  return new Promise((resolveClient, rejectClient) => {
    const socket: Socket = connect(socketPath)
    const state = createRawState(socket)
    socket.on('data', (chunk: Buffer) => handleRawChunk(state, chunk))
    socket.on('error', () => undefined)
    socket.on('close', () => {
      rejectWaiters(state)
      state.resolveClosed()
    })
    socket.once('connect', () => {
      socket.setNoDelay(true)
      resolveClient(rawClientOf(state))
    })
    socket.once('error', (error) => rejectClient(error))
  })
}
