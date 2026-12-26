import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import type { Socket } from 'node:net'
import { PassThrough, Writable } from 'node:stream'
import { RenderError } from './errors.ts'
import { assertSandboxEnv } from './sandbox-policy.ts'
import { SANDBOX_LIMITS } from './sandbox-config.ts'
import type { SandboxJob, SandboxStream, SandboxStreamSpec } from './sandbox-types.ts'
import { resolveWorkerClientConfig } from './worker-config.ts'
import { decodeBase64, encodeBase64, parseWorkerError, type WorkerStreamRequest } from './worker-protocol.ts'
import {
  STREAM_CLEANUP_TIMEOUT_MS,
  attachFrameReader,
  connectWorker,
  disposeSocket,
  nextRequestId,
  sendLine,
  streamRequest,
  timeoutOf,
  type WireFrame,
} from './worker-client-transport.ts'

class WorkerChild extends EventEmitter {
  pid: number | undefined = undefined
  exitCode: number | null = null
  signalCode: NodeJS.Signals | null = null
  killed = false
  private readonly onKill: (signal?: NodeJS.Signals | number) => void

  constructor(onKill: (signal?: NodeJS.Signals | number) => void) {
    super()
    this.onKill = onKill
  }

  kill(signal?: NodeJS.Signals | number): boolean {
    if (this.killed) return false
    this.killed = true
    this.onKill(signal)
    return true
  }
}

function disconnectError(): RenderError {
  return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程连接中断', 'WORKER_DISCONNECTED')
}

function protocolError(detail: string): RenderError {
  return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '渲染工作进程协议错误', detail)
}

function serializeForClient(error: unknown): { code: string; message: string; detail?: string } {
  if (error instanceof RenderError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.detail === undefined ? {} : { detail: error.detail }),
    }
  }
  return { code: 'RENDER_SANDBOX_UNAVAILABLE', message: '渲染工作进程协议错误', detail: 'WORKER_PROTOCOL' }
}

function cleanupWait(): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, STREAM_CLEANUP_TIMEOUT_MS)
    timer.unref?.()
  })
}

class WorkerStreamSession {
  readonly socket: Socket
  readonly requestId: string
  readonly readable = new PassThrough()
  readonly stderr = new PassThrough()
  readonly child: WorkerChild
  readonly writable: Writable
  private readonly closedPromise: Promise<void>
  private resolveClosed: () => void = () => undefined
  private failureError: RenderError | undefined
  private spawnEmitted = false
  private exitEmitted = false
  private serverClosed = false
  private socketDisposed = false
  private userClosed = false
  private cleanupPromise: Promise<void> | undefined

  constructor(socket: Socket, requestId: string) {
    this.socket = socket
    this.requestId = requestId
    this.closedPromise = new Promise<void>((resolve) => {
      this.resolveClosed = resolve
    })
    this.writable = new Writable({
      write: (chunk, _encoding, callback) => {
        this.writeStdin(chunk)
        callback()
      },
      final: (callback) => {
        this.finishStdin()
        callback()
      },
    })
    this.child = new WorkerChild(() => {
      sendLine(socket, { type: 'cancel', requestId })
    })
  }

  private writeStdin(chunk: Buffer | string): void {
    const ok = sendLine(this.socket, {
      type: 'stdin',
      requestId: this.requestId,
      data: encodeBase64(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
    })
    if (!ok) this.markFailure(disconnectError())
  }

  private finishStdin(): void {
    sendLine(this.socket, { type: 'close-stdin', requestId: this.requestId })
  }

  private dispose(): void {
    if (this.socketDisposed) return
    this.socketDisposed = true
    disposeSocket(this.socket)
  }

  private emitExit(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.exitEmitted) return
    this.exitEmitted = true
    this.child.exitCode = code
    this.child.signalCode = signal
    this.readable.end()
    this.stderr.end()
    this.child.emit('exit', code, signal)
  }

  private markFailure(error: RenderError): void {
    if (this.failureError === undefined) this.failureError = error
    this.readable.end()
    this.stderr.end()
    if (!this.spawnEmitted) {
      this.child.emit('error', error)
      return
    }
    this.emitExit(null, null)
  }

  private handleDataFrame(type: 'stdout' | 'stderr', rawData: unknown): void {
    let data: Buffer
    try {
      data = decodeBase64(rawData, `WORKER_PROTOCOL:${type}`)
    } catch (error) {
      this.markFailure(parseWorkerError(serializeForClient(error)))
      return
    }
    if (this.exitEmitted) return
    if (type === 'stdout') this.readable.write(data)
    else this.stderr.write(data)
  }

  private handleExitFrame(frame: WireFrame): void {
    const code = typeof frame.code === 'number' ? frame.code : null
    const signal = typeof frame.signal === 'string' ? (frame.signal as NodeJS.Signals) : null
    this.emitExit(code, signal)
  }

  private handleFrame(frame: WireFrame): boolean {
    if (frame.type === 'started') {
      if (!this.spawnEmitted) {
        this.spawnEmitted = true
        this.child.emit('spawn')
      }
      return this.serverClosed
    }
    if (frame.type === 'stdout' || frame.type === 'stderr') {
      this.handleDataFrame(frame.type, frame.data)
      return this.serverClosed
    }
    if (frame.type === 'error') {
      this.markFailure(parseWorkerError(frame.error))
      return this.serverClosed
    }
    if (frame.type === 'exit') {
      this.handleExitFrame(frame)
      return this.serverClosed
    }
    if (frame.type === 'closed') {
      this.serverClosed = true
      this.resolveClosed()
      return true
    }
    this.markFailure(protocolError(`WORKER_PROTOCOL:frame:${frame.type}`))
    return this.serverClosed
  }

  private failSocket(): void {
    if (!this.serverClosed && !this.exitEmitted) this.markFailure(disconnectError())
    if (!this.serverClosed && this.userClosed && this.failureError === undefined) {
      this.failureError = disconnectError()
    }
    this.resolveClosed()
  }

  wireSocket(): void {
    attachFrameReader(this.socket, this.requestId, {
      onFrame: (frame) => this.handleFrame(frame),
      onError: (error) => {
        this.markFailure(error)
        this.dispose()
      },
    })
    this.socket.on('error', () => this.failSocket())
    this.socket.on('close', () => this.failSocket())
  }

  send(request: WorkerStreamRequest): void {
    if (!sendLine(this.socket, request)) {
      this.dispose()
      throw new RenderError('RENDER_SANDBOX_UNAVAILABLE', '无法发送渲染工作进程请求', 'WORKER_SOCKET:write')
    }
  }

  failure(): RenderError | undefined {
    return this.failureError
  }

  cleanup(): Promise<void> {
    if (this.cleanupPromise !== undefined) return this.cleanupPromise
    this.cleanupPromise = this.runCleanup()
    return this.cleanupPromise
  }

  private async runCleanup(): Promise<void> {
    this.userClosed = true
    if (!this.serverClosed) sendLine(this.socket, { type: 'cancel', requestId: this.requestId })
    if (!this.serverClosed) await Promise.race([this.closedPromise, cleanupWait()])
    this.writable.end()
    this.readable.destroy()
    this.stderr.destroy()
    this.dispose()
    this.resolveClosed()
  }

  toStream(): SandboxStream {
    return {
      child: this.child as unknown as ChildProcess,
      writable: this.writable,
      readable: this.readable,
      stderr: this.stderr,
      failure: () => this.failure(),
      cleanup: () => this.cleanup(),
    }
  }
}

export async function spawnSandboxStreamViaWorker(
  job: SandboxJob,
  spec: SandboxStreamSpec,
  mappedArgs: readonly string[],
): Promise<SandboxStream> {
  assertSandboxEnv(spec.env)
  const clientConfig = resolveWorkerClientConfig(job.workerEnv)
  const requestId = nextRequestId()
  const timeoutMs = timeoutOf(spec.timeoutMs ?? SANDBOX_LIMITS.maxWallClockMs)
  const request = streamRequest({
    job,
    requestId,
    toolRole: spec.toolRole,
    mappedArgs,
    env: spec.env,
    timeoutMs,
    label: 'Chromium',
  })
  const socket = await connectWorker(clientConfig)
  const session = new WorkerStreamSession(socket, requestId)
  session.wireSocket()
  session.send(request)
  return session.toStream()
}
