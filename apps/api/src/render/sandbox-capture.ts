import type { ChildProcess } from 'node:child_process'
import { RenderError } from './errors.ts'
import type { SandboxCommandInput } from './sandbox-types.ts'

export const DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024 * 1024
const MAX_STDERR_CHARS = 8192

export type Capture = {
  chunks: Buffer[]
  bytes: number
  stderr: string
  exceeded: boolean
  timedOut: boolean
  settled: boolean
  spawnError: Error | undefined
}

export function emptyCapture(): Capture {
  return {
    chunks: [],
    bytes: 0,
    stderr: '',
    exceeded: false,
    timedOut: false,
    settled: false,
    spawnError: undefined,
  }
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

export function attachCapture(
  child: ChildProcess,
  capture: Capture,
  cap: number,
  onExceeded: () => void,
): void {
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

export function commandFailure(
  options: SandboxCommandInput,
  capture: Capture,
  code: number | null,
): RenderError {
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
