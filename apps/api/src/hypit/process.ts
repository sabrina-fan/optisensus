import { spawn } from 'node:child_process'
import { fail, type HypitDiagnosticCode } from './errors.ts'

const MAX_CAPTURE_BYTES = 64 * 1024 * 1024
const MAX_STDERR_BYTES = 8192
const DEFAULT_TIMEOUT_MS = 30_000

export type ProcessOptions = {
  command: string
  args: readonly string[]
  timeoutMs?: number
  cwd?: string
  env?: NodeJS.ProcessEnv
  label?: string
  missingCode?: HypitDiagnosticCode
  timeoutCode?: HypitDiagnosticCode
  failureCode?: HypitDiagnosticCode
  maxCaptureBytes?: number
}

export type ProcessResult = {
  stdout: Buffer
  stderr: string
  exitCode: number
}

function cleanProcessEnv(overrides: Partial<NodeJS.ProcessEnv> = {}): NodeJS.ProcessEnv {
  const passthrough = ['PATH', 'LANG', 'LC_ALL', 'TMPDIR']
  const env: NodeJS.ProcessEnv = { LANG: 'C.UTF-8', NODE_ENV: 'production' }
  for (const key of passthrough) {
    const value = process.env[key]
    if (value !== undefined && value !== '') env[key] = value
  }
  return { ...env, ...overrides, NODE_ENV: overrides.NODE_ENV ?? env.NODE_ENV }
}

function decodeStderr(chunks: Buffer[]): string {
  const joined = Buffer.concat(chunks)
  const bounded =
    joined.length > MAX_STDERR_BYTES ? joined.subarray(joined.length - MAX_STDERR_BYTES) : joined
  return bounded.toString('utf8').trim()
}

type SpawnCapture = {
  stdout: Buffer
  stderrChunks: Buffer[]
  exitCode: number | null
  signal: NodeJS.Signals | null
  spawnError: Error | undefined
  exceeded: boolean
}

function spawnCapture(options: ProcessOptions, timeoutMs: number): Promise<SpawnCapture> {
  return new Promise((resolve) => {
    const cap = options.maxCaptureBytes ?? MAX_CAPTURE_BYTES
    const capture: SpawnCapture = {
      stdout: Buffer.alloc(0),
      stderrChunks: [],
      exitCode: null,
      signal: null,
      spawnError: undefined,
      exceeded: false,
    }
    const child = spawn(options.command, [...options.args], {
      cwd: options.cwd,
      env: options.env ?? cleanProcessEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      capture.signal = 'SIGKILL'
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      if (capture.stdout.length + chunk.length > cap) {
        capture.exceeded = true
        child.kill('SIGKILL')
        return
      }
      capture.stdout = Buffer.concat([capture.stdout, chunk])
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (capture.stderrChunks.length < 64) capture.stderrChunks.push(chunk)
    })
    child.on('error', (error) => {
      capture.spawnError = error
    })
    child.on('close', (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      capture.exitCode = code
      capture.signal = signal ?? capture.signal
      resolve(capture)
    })
  })
}

function processError(options: ProcessOptions, capture: SpawnCapture): never {
  const label = options.label ?? options.command
  if (capture.spawnError !== undefined) {
    fail(options.missingCode ?? 'DEPENDENCY_MISSING', `缺少依赖：${label}`, capture.spawnError.message)
  }
  if (capture.signal === 'SIGKILL') {
    fail(options.timeoutCode ?? 'PROCESS_TIMEOUT', `${label}超时`)
  }
  if (capture.exceeded) {
    fail('SOURCE_TOO_LARGE', `${label}输出超过大小上限`)
  }
  const stderr = decodeStderr(capture.stderrChunks)
  fail(
    options.failureCode ?? 'PROCESS_FAILED',
    `${label}失败（退出码 ${capture.exitCode ?? '未知'}）`,
    stderr.length > 0 ? stderr : undefined,
  )
}

function validateTimeout(options: ProcessOptions, timeoutMs: number): void {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    fail(options.timeoutCode ?? 'PROCESS_TIMEOUT', `${options.label ?? options.command}超时`)
  }
}

function captureFailed(capture: SpawnCapture): boolean {
  if (capture.spawnError !== undefined) return true
  if (capture.signal === 'SIGKILL') return true
  return capture.exceeded
}

export async function runProcess(options: ProcessOptions): Promise<ProcessResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  validateTimeout(options, timeoutMs)
  const capture = await spawnCapture(options, timeoutMs)
  if (captureFailed(capture)) processError(options, capture)
  if (capture.exitCode !== 0) processError(options, capture)
  return {
    stdout: capture.stdout,
    stderr: decodeStderr(capture.stderrChunks),
    exitCode: capture.exitCode ?? 0,
  }
}
