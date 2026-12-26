import type { Socket } from 'node:net'
import { RenderError } from './errors.ts'
import { assertSandboxEnv } from './sandbox-policy.ts'
import { inferSandboxToolRole } from './sandbox-docker.ts'
import type { SandboxCommandInput, SandboxCommandResult, SandboxJob } from './sandbox-types.ts'
import { resolveWorkerClientConfig } from './worker-config.ts'
import { decodeBase64, parseWorkerError, type WorkerCommandRequest } from './worker-protocol.ts'
import {
  CLIENT_TIMEOUT_SLACK_MS,
  attachFrameReader,
  commandRequest,
  connectWorker,
  disposeSocket,
  nextRequestId,
  sendLine,
  timeoutOf,
  type WireFrame,
} from './worker-client-transport.ts'

type CommandSession = {
  socket: Socket
  requestId: string
  request: WorkerCommandRequest
  options: SandboxCommandInput
  cap: number
  chunks: Buffer[]
  total: number
  settled: boolean
  timer: NodeJS.Timeout | undefined
  resolve(result: SandboxCommandResult): void
  reject(error: unknown): void
}

function protocolError(detail: string): RenderError {
  return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程协议错误', detail)
}

function resultError(options: SandboxCommandInput, detail: string): RenderError {
  return new RenderError(options.failureCode ?? 'RENDER_FAILED', `${options.label}失败`, detail)
}

function failCommand(session: CommandSession, error: unknown): void {
  if (session.settled) return
  session.settled = true
  if (session.timer !== undefined) clearTimeout(session.timer)
  disposeSocket(session.socket)
  session.reject(error)
}

function completeCommand(session: CommandSession, stderr: string): void {
  if (session.settled) return
  session.settled = true
  if (session.timer !== undefined) clearTimeout(session.timer)
  disposeSocket(session.socket)
  session.resolve({ stdout: Buffer.concat(session.chunks), stderr, exitCode: 0 })
}

function pushCommandStdout(session: CommandSession, data: unknown): void {
  let chunk: Buffer
  try {
    chunk = decodeBase64(data, 'WORKER_PROTOCOL:stdout')
  } catch (error) {
    failCommand(session, error)
    return
  }
  session.total += chunk.length
  if (session.total > session.cap) {
    failCommand(
      session,
      new RenderError(
        session.options.failureCode ?? 'RENDER_FAILED',
        `${session.options.label}输出超过大小上限`,
      ),
    )
    return
  }
  session.chunks.push(chunk)
}

function handleResultFrame(session: CommandSession, frame: WireFrame): void {
  if (frame.exitCode !== 0) {
    failCommand(session, resultError(session.options, `退出码 ${String(frame.exitCode)}`))
    return
  }
  const stderr = typeof frame.stderr === 'string' ? frame.stderr : ''
  completeCommand(session, stderr)
}

function handleCommandFrame(session: CommandSession, frame: WireFrame): boolean {
  if (frame.type === 'stdout') {
    pushCommandStdout(session, frame.data)
    return session.settled
  }
  if (frame.type === 'stderr' || frame.type === 'started') return false
  if (frame.type === 'result') {
    handleResultFrame(session, frame)
    return true
  }
  if (frame.type === 'error') {
    failCommand(session, parseWorkerError(frame.error))
    return true
  }
  failCommand(session, protocolError(`WORKER_PROTOCOL:frame:${frame.type}`))
  return true
}

function startCommandSession(session: CommandSession): void {
  session.timer = setTimeout(() => {
    failCommand(
      session,
      new RenderError(
        session.options.timeoutCode ?? 'RENDER_TIMEOUT',
        `${session.options.label}超时`,
        'WORKER_CLIENT_TIMEOUT',
      ),
    )
  }, session.request.timeoutMs + CLIENT_TIMEOUT_SLACK_MS)
  attachFrameReader(session.socket, session.requestId, {
    onFrame: (frame) => handleCommandFrame(session, frame),
    onError: (error) => failCommand(session, error),
  })
  session.socket.on('error', () => {
    failCommand(
      session,
      new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程连接中断', 'WORKER_DISCONNECTED'),
    )
  })
  session.socket.on('close', () => {
    failCommand(
      session,
      new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程连接中断', 'WORKER_DISCONNECTED'),
    )
  })
  if (!sendLine(session.socket, session.request)) {
    failCommand(
      session,
      new RenderError('RENDER_SANDBOX_UNAVAILABLE', '无法发送渲染工作进程请求', 'WORKER_SOCKET:write'),
    )
  }
}

export async function runSandboxCommandViaWorker(
  job: SandboxJob,
  options: SandboxCommandInput,
  mappedArgs: readonly string[],
  cap: number,
): Promise<SandboxCommandResult> {
  assertSandboxEnv(options.env)
  const clientConfig = resolveWorkerClientConfig(job.workerEnv)
  const requestId = nextRequestId()
  const toolRole = options.toolRole ?? inferSandboxToolRole(options.command, options.label)
  const request = commandRequest(
    {
      job,
      requestId,
      toolRole,
      mappedArgs,
      env: options.env,
      timeoutMs: timeoutOf(options.timeoutMs),
      label: options.label,
    },
    cap,
    options,
  )
  const socket = await connectWorker(clientConfig)
  return new Promise<SandboxCommandResult>((resolve, reject) => {
    startCommandSession({
      socket,
      requestId,
      request,
      options,
      cap,
      chunks: [],
      total: 0,
      settled: false,
      timer: undefined,
      resolve,
      reject,
    })
  })
}
