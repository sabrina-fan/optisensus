import { spawn, type ChildProcess } from 'node:child_process'
import { RenderError, renderFail, type RenderErrorCode } from './errors.ts'
import { assertSandboxEnv } from './sandbox-policy.ts'

const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024
const MAX_STDERR_CHARS = 8192

export type SandboxCommandOptions = {
  command: string
  args: readonly string[]
  env: NodeJS.ProcessEnv
  cwd?: string
  timeoutMs: number
  label: string
  maxOutputBytes?: number
  missingCode?: RenderErrorCode
  timeoutCode?: RenderErrorCode
  failureCode?: RenderErrorCode
}

export type SandboxCommandResult = {
  stdout: Buffer
  stderr: string
  exitCode: number
}

type Capture = {
  chunks: Buffer[]
  bytes: number
  stderr: string
  exceeded: boolean
  timedOut: boolean
  settled: boolean
  spawnError: Error | undefined
}

export function terminateProcessTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGKILL'): void {
  if (child.pid === undefined) {
    child.kill(signal)
    return
  }
  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, signal)
      return
    } catch {
      /* 进程组可能已退出，回退到直接终止子进程 */
    }
  }
  child.kill(signal)
}

function commandFailure(options: SandboxCommandOptions, capture: Capture, code: number | null): RenderError {
  if (capture.spawnError !== undefined) {
    return new RenderError(
      options.missingCode ?? 'RENDER_DEPENDENCY_MISSING',
      `缺少渲染依赖：${options.label}`,
      capture.spawnError.message,
    )
  }
  if (capture.timedOut) {
    return new RenderError(options.timeoutCode ?? 'RENDER_TIMEOUT', `${options.label}超时`)
  }
  if (capture.exceeded) {
    return new RenderError(options.failureCode ?? 'RENDER_FAILED', `${options.label}输出超过大小上限`)
  }
  const detail = capture.stderr.trim()
  return new RenderError(
    options.failureCode ?? 'RENDER_FAILED',
    `${options.label}失败（退出码 ${code ?? '未知'}）`,
    detail.length > 0 ? detail.slice(-MAX_STDERR_CHARS) : undefined,
  )
}

function attachCapture(child: ChildProcess, capture: Capture, cap: number, onExceeded: () => void): void {
  child.stdout?.on('data', (chunk: Buffer) => {
    if (capture.exceeded) return
    capture.bytes += chunk.length
    if (capture.bytes > cap) {
      capture.exceeded = true
      onExceeded()
      return
    }
    capture.chunks.push(chunk)
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    capture.stderr = `${capture.stderr}${chunk.toString('utf8')}`.slice(-MAX_STDERR_CHARS)
  })
}

export async function runSandboxCommand(options: SandboxCommandOptions): Promise<SandboxCommandResult> {
  assertSandboxEnv(options.env)
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    renderFail(options.timeoutCode ?? 'RENDER_TIMEOUT', `${options.label}超时`)
  }
  const cap = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
  return new Promise<SandboxCommandResult>((resolve, reject) => {
    let child: ChildProcess
    try {
      child = spawn(options.command, [...options.args], {
        env: options.env,
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      reject(
        new RenderError(
          options.missingCode ?? 'RENDER_DEPENDENCY_MISSING',
          `缺少渲染依赖：${options.label}`,
          detail,
        ),
      )
      return
    }
    const capture: Capture = {
      chunks: [],
      bytes: 0,
      stderr: '',
      exceeded: false,
      timedOut: false,
      settled: false,
      spawnError: undefined,
    }
    const timer = setTimeout(() => {
      capture.timedOut = true
      terminateProcessTree(child)
    }, options.timeoutMs)
    attachCapture(child, capture, cap, () => terminateProcessTree(child))
    child.on('error', (error) => {
      capture.spawnError = error
    })
    child.on('close', (code) => {
      if (capture.settled) return
      capture.settled = true
      clearTimeout(timer)
      if (capture.spawnError !== undefined || capture.timedOut || capture.exceeded || code !== 0) {
        reject(commandFailure(options, capture, code))
        return
      }
      resolve({
        stdout: Buffer.concat(capture.chunks),
        stderr: capture.stderr.trim(),
        exitCode: 0,
      })
    })
  })
}
