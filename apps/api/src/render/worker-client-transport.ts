import { randomBytes } from 'node:crypto'
import { connect, type Socket } from 'node:net'
import { RenderError, renderFail } from './errors.ts'
import { assertSandboxEnv } from './sandbox-policy.ts'
import type { SandboxToolRole } from './sandbox-config.ts'
import type { SandboxCommandInput, SandboxJob } from './sandbox-types.ts'
import type { WorkerClientConfig } from './worker-config.ts'
import {
  MAX_PROTOCOL_LINE_BYTES,
  WORKER_PROTOCOL_VERSION,
  type WorkerCommandRequest,
  type WorkerStreamRequest,
} from './worker-protocol.ts'

export const CLIENT_TIMEOUT_SLACK_MS = 5_000
export const STREAM_CLEANUP_TIMEOUT_MS = 6_000

export function nextRequestId(): string {
  return randomBytes(8).toString('hex')
}

export function envRecord(env: NodeJS.ProcessEnv): Record<string, string> {
  assertSandboxEnv(env)
  const record: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') record[key] = value
  }
  return record
}

export function timeoutOf(timeoutMs: number): number {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return renderFail('RENDER_TIMEOUT', '渲染超时')
  }
  return Math.max(1, Math.ceil(timeoutMs))
}

export function connectWorker(config: WorkerClientConfig): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(config.socketPath)
    let settled = false
    const fail = (error: Error | undefined): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      const code = (error as NodeJS.ErrnoException | undefined)?.code ?? 'connect'
      reject(new RenderError('RENDER_SANDBOX_UNAVAILABLE', '无法连接渲染工作进程', `WORKER_SOCKET:${code}`))
    }
    const timer = setTimeout(() => {
      fail(new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程连接超时', 'WORKER_SOCKET:timeout'))
    }, config.connectTimeoutMs)
    socket.once('error', fail)
    socket.once('connect', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.off('error', fail)
      socket.setNoDelay(true)
      resolve(socket)
    })
  })
}

export function disposeSocket(socket: Socket): void {
  socket.removeAllListeners()
  socket.on('error', () => undefined)
  socket.destroy()
}

export function sendLine(socket: Socket, message: unknown): boolean {
  if (socket.destroyed || !socket.writable) return false
  try {
    return socket.write(`${JSON.stringify(message)}\n`)
  } catch {
    return false
  }
}

export type WireFrame = Record<string, unknown> & { type: string; requestId: string }

function parseFrame(line: string, requestId: string): WireFrame | RenderError {
  let parsed: unknown
  try {
    parsed = JSON.parse(line) as unknown
  } catch {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程消息无法解析', 'WORKER_PROTOCOL:json')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return new RenderError(
      'RENDER_SANDBOX_UNAVAILABLE',
      '渲染工作进程消息格式不合法',
      'WORKER_PROTOCOL:frame',
    )
  }
  const record = parsed as Record<string, unknown>
  if (typeof record.type !== 'string') {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程消息缺少类型', 'WORKER_PROTOCOL:type')
  }
  if (record.requestId !== requestId) {
    return new RenderError(
      'RENDER_SANDBOX_UNAVAILABLE',
      '渲染工作进程消息请求标识不匹配',
      'WORKER_PROTOCOL:request-id',
    )
  }
  return record as WireFrame
}

export type FrameReader = {
  onFrame(frame: WireFrame): boolean
  onError(error: RenderError): void
}

export function attachFrameReader(socket: Socket, requestId: string, reader: FrameReader): void {
  let buffer: Buffer = Buffer.alloc(0)
  socket.on('data', (chunk: Buffer) => {
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk])
    for (;;) {
      const newline = buffer.indexOf(0x0a)
      if (newline === -1) {
        if (buffer.length > MAX_PROTOCOL_LINE_BYTES) {
          reader.onError(
            new RenderError(
              'RENDER_SANDBOX_UNAVAILABLE',
              '渲染工作进程协议错误',
              'WORKER_PROTOCOL:line-too-large',
            ),
          )
        }
        return
      }
      const line = buffer.subarray(0, newline).toString('utf8')
      buffer = buffer.subarray(newline + 1)
      if (line.length === 0) continue
      const frame = parseFrame(line, requestId)
      if (frame instanceof RenderError) {
        reader.onError(frame)
        return
      }
      if (reader.onFrame(frame)) return
    }
  })
}

type RequestBaseInput = {
  job: SandboxJob
  requestId: string
  toolRole: SandboxToolRole
  mappedArgs: readonly string[]
  env: NodeJS.ProcessEnv
  timeoutMs: number
  label: string
}

function requestBase(input: RequestBaseInput) {
  return {
    protocol: WORKER_PROTOCOL_VERSION,
    requestId: input.requestId,
    jobId: input.job.id,
    toolRole: input.toolRole,
    args: input.mappedArgs,
    mounts: input.job.mounts.map((mount) => ({ ...mount })),
    env: envRecord(input.env),
    timeoutMs: input.timeoutMs,
    label: input.label,
  }
}

export function commandRequest(
  input: RequestBaseInput,
  cap: number,
  codes: Pick<SandboxCommandInput, 'missingCode' | 'timeoutCode' | 'failureCode'>,
): WorkerCommandRequest {
  return {
    type: 'command',
    ...requestBase(input),
    maxOutputBytes: cap,
    ...(codes.missingCode === undefined ? {} : { missingCode: codes.missingCode }),
    ...(codes.timeoutCode === undefined ? {} : { timeoutCode: codes.timeoutCode }),
    ...(codes.failureCode === undefined ? {} : { failureCode: codes.failureCode }),
  }
}

export function streamRequest(input: RequestBaseInput): WorkerStreamRequest {
  return { type: 'stream', ...requestBase(input) }
}
