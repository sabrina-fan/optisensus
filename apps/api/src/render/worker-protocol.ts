import { RenderError, isRenderError, isRenderErrorCode, type RenderErrorCode } from './errors.ts'
import type { SandboxToolRole } from './sandbox-config.ts'
import type { SandboxMount } from './sandbox-types.ts'

export const WORKER_PROTOCOL_VERSION = 1
export const MAX_PROTOCOL_LINE_BYTES = 1024 * 1024

export type WorkerCommandRequest = {
  type: 'command'
  protocol: number
  requestId: string
  jobId: string
  toolRole: SandboxToolRole
  args: readonly string[]
  mounts: readonly SandboxMount[]
  env: Readonly<Record<string, string>>
  timeoutMs: number
  label: string
  maxOutputBytes?: number
  missingCode?: RenderErrorCode
  timeoutCode?: RenderErrorCode
  failureCode?: RenderErrorCode
}

export type WorkerStreamRequest = {
  type: 'stream'
  protocol: number
  requestId: string
  jobId: string
  toolRole: SandboxToolRole
  args: readonly string[]
  mounts: readonly SandboxMount[]
  env: Readonly<Record<string, string>>
  timeoutMs: number
  label: string
}

export type WorkerClientMessage =
  | WorkerCommandRequest
  | WorkerStreamRequest
  | { type: 'stdin'; requestId: string; data: string }
  | { type: 'close-stdin'; requestId: string }
  | { type: 'cancel'; requestId: string }

export type WorkerErrorPayload = {
  code: RenderErrorCode
  message: string
  detail?: string
}

export type WorkerServerMessage =
  | { type: 'started'; requestId: string }
  | { type: 'stdout'; requestId: string; data: string }
  | { type: 'stderr'; requestId: string; data: string }
  | { type: 'result'; requestId: string; exitCode: number; stderr: string }
  | { type: 'exit'; requestId: string; code: number | null; signal: string | null }
  | { type: 'closed'; requestId: string }
  | { type: 'error'; requestId: string; error: WorkerErrorPayload }

export function serializeWorkerError(error: unknown): WorkerErrorPayload {
  if (isRenderError(error)) {
    return {
      code: error.code,
      message: error.message,
      ...(error.detail === undefined ? {} : { detail: error.detail }),
    }
  }
  if (error instanceof RenderError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.detail === undefined ? {} : { detail: error.detail }),
    }
  }
  return {
    code: 'RENDER_SANDBOX_UNAVAILABLE',
    message: '渲染工作进程内部错误',
    detail: 'WORKER_INTERNAL',
  }
}

export function parseWorkerError(value: unknown): RenderError {
  if (typeof value !== 'object' || value === null) {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程返回无效错误', 'WORKER_PROTOCOL')
  }
  const record = value as Record<string, unknown>
  const code = record.code
  if (!isRenderErrorCode(code)) {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程返回未知错误码', 'WORKER_PROTOCOL')
  }
  const message =
    typeof record.message === 'string' && record.message.length > 0 ? record.message : '渲染工作进程失败'
  const detail = typeof record.detail === 'string' ? record.detail : undefined
  return new RenderError(code, message, detail)
}

export function workerRequestError(detail: string, message = '渲染工作进程拒绝未授权请求'): RenderError {
  return new RenderError('RENDER_SANDBOX_UNAVAILABLE', message, detail)
}

export function invalidWorkerRequest(detail: string, message = '渲染工作进程拒绝未授权请求'): never {
  throw workerRequestError(detail, message)
}

export function encodeBase64(data: Buffer): string {
  return data.toString('base64')
}

export function decodeBase64(data: unknown, detail: string): Buffer {
  if (typeof data !== 'string') invalidWorkerRequest(detail)
  const bytes = Buffer.from(data, 'base64')
  if (bytes.toString('base64') !== data.replace(/\s+/gu, '')) invalidWorkerRequest(detail)
  return bytes
}
