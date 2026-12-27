import { chmod, mkdir, unlink } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { renderFail } from './errors.ts'
import type { OrphanReapReport } from './sandbox-reaper.ts'
import { currentWorkerOwner, touchWorkerReservations, type WorkerOwner } from './worker-ledger.ts'
import { ensureWorkerOwnerScope, ensureWorkerStateDir, workerStateDir } from './worker-state.ts'
import { endSocket, sendError } from './worker-frames.ts'
import { handleWorkerLine, type MessageRuntime } from './worker-messages.ts'
import { prepareSocketPath, realpathIfExists } from './worker-process.ts'
import { createWorkerReaper, type WorkerReaper } from './worker-reaper.ts'
import {
  attachSessionConnection,
  createSession,
  type ActiveOperation,
  type Session,
} from './worker-session.ts'
import { workerRequestError } from './worker-protocol.ts'
import type { RenderWorkerConfig } from './worker-config.ts'

export type RenderWorkerServer = {
  readonly config: RenderWorkerConfig
  readonly socketPath: string
  readonly realWorkRoot: string
  reapNow(): Promise<OrphanReapReport>
  close(options?: { graceMs?: number }): Promise<void>
}

function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  })
}

function listenServer(server: Server, socketPath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      reject(
        renderFail(
          'RENDER_SANDBOX_UNAVAILABLE',
          '渲染工作进程无法监听套接字',
          `WORKER_SOCKET:listen:${error.message}`,
        ),
      )
    }
    server.once('error', onError)
    server.listen(socketPath, () => {
      server.off('error', onError)
      resolve()
    })
  })
}

class RenderWorkerServerRuntime implements RenderWorkerServer {
  readonly config: RenderWorkerConfig
  readonly socketPath: string
  realWorkRoot = ''
  private realStateDir = ''
  private readonly sessions = new Set<Session>()
  private readonly operations = new Set<ActiveOperation>()
  private reaper: WorkerReaper | undefined
  private closing = false
  private server: Server | undefined
  private messageRuntime: MessageRuntime | undefined
  private heartbeatTimer: NodeJS.Timeout | undefined
  private reapTimer: NodeJS.Timeout | undefined

  constructor(config: RenderWorkerConfig) {
    this.config = config
    this.socketPath = config.socketPath
  }

  async start(): Promise<void> {
    await this.prepareWorkRoot()
    const ownerScope = await ensureWorkerOwnerScope(this.realWorkRoot)
    const owner = currentWorkerOwner(this.config.instance)
    const reaper = createWorkerReaper(this.config, () => this.closing, ownerScope)
    this.reaper = reaper
    await prepareSocketPath(this.config.socketPath)
    this.messageRuntime = {
      config: this.config,
      owner,
      ownerScope,
      realWorkRoot: this.realWorkRoot,
      realStateDir: this.realStateDir,
      reaper,
      finishSession: (session) => this.finishSession(session),
      trackOperation: (operation) => this.trackOperation(operation),
    }
    const server = createServer((socket) => this.acceptConnection(socket))
    this.server = server
    await listenServer(server, this.config.socketPath)
    await this.secureSocket(server)
    await reaper.run().catch(() => undefined)
    this.startTimers(owner, reaper)
  }

  private async prepareWorkRoot(): Promise<void> {
    await mkdir(this.config.workRoot, { recursive: true, mode: 0o700 })
    await ensureWorkerStateDir(this.config.workRoot)
    await chmod(workerStateDir(this.config.workRoot), 0o700).catch(() => undefined)
    this.realWorkRoot = await realpathIfExists(this.config.workRoot)
    this.realStateDir = await realpathIfExists(workerStateDir(this.config.workRoot))
  }

  private async secureSocket(server: Server): Promise<void> {
    await chmod(this.config.socketPath, 0o600).catch(() => {
      server.close()
      renderFail('RENDER_SANDBOX_UNAVAILABLE', '无法设置渲染工作进程套接字权限', 'WORKER_SOCKET:chmod')
    })
  }

  private startTimers(owner: WorkerOwner, reaper: WorkerReaper): void {
    this.heartbeatTimer = setInterval(() => {
      void touchWorkerReservations(this.config.workRoot, owner, this.config.leaseMs).catch(() => undefined)
    }, this.config.heartbeatMs)
    this.heartbeatTimer.unref?.()
    this.reapTimer = setInterval(() => {
      reaper.runSafe()
    }, this.config.reapIntervalMs)
    this.reapTimer.unref?.()
  }

  private async finishSession(session: Session): Promise<void> {
    if (session.closed) return
    session.closed = true
    this.sessions.delete(session)
    endSocket(session.socket)
  }

  private trackOperation(operation: ActiveOperation): void {
    this.operations.add(operation)
    void operation.done.finally(() => {
      this.operations.delete(operation)
    })
  }

  private acceptConnection(socket: Socket): void {
    const runtime = this.messageRuntime
    if (this.closing || runtime === undefined) {
      socket.destroy()
      return
    }
    const session = createSession(socket)
    this.sessions.add(session)
    attachSessionConnection(session, {
      onLine: (target, line) => handleWorkerLine(runtime, target, line),
      onLineTooLarge: (target) => {
        sendError(target.socket, '00000000', workerRequestError('WORKER_PROTOCOL:line-too-large'))
        void this.finishSession(target)
      },
      onClose: (target) => {
        this.sessions.delete(target)
      },
    })
  }

  reapNow(): Promise<OrphanReapReport> {
    if (this.reaper === undefined) {
      return Promise.resolve({
        ok: false,
        scanned: 0,
        removed: [],
        skipped: 0,
        errors: ['worker not started'],
      })
    }
    return this.reaper.reapNow()
  }

  async close(options: { graceMs?: number } = {}): Promise<void> {
    if (this.closing) return
    this.closing = true
    if (this.heartbeatTimer !== undefined) clearInterval(this.heartbeatTimer)
    if (this.reapTimer !== undefined) clearInterval(this.reapTimer)
    const closed = this.closeServer()
    for (const operation of this.operations) operation.cancel()
    const graceMs = options.graceMs ?? this.config.shutdownGraceMs
    if (this.operations.size > 0) {
      await Promise.race([
        Promise.allSettled([...this.operations].map((operation) => operation.done)),
        delay(graceMs),
      ])
    }
    for (const session of this.sessions) {
      session.closed = true
      session.socket.destroy()
    }
    this.sessions.clear()
    await Promise.race([closed, delay(1000)])
    await unlink(this.config.socketPath).catch(() => undefined)
  }

  private closeServer(): Promise<void> {
    const server = this.server
    if (server === undefined) return Promise.resolve()
    return new Promise<void>((resolve) => {
      try {
        server.close(() => resolve())
      } catch {
        resolve()
      }
    })
  }
}

export async function startRenderWorkerServer(config: RenderWorkerConfig): Promise<RenderWorkerServer> {
  const runtime = new RenderWorkerServerRuntime(config)
  await runtime.start()
  return runtime
}
