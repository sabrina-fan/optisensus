export type CdpEvent = {
  method: string
  params: Record<string, unknown> | undefined
  sessionId: string | undefined
}

type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

type MessageRecord = {
  id?: number
  method?: string
  params?: Record<string, unknown>
  sessionId?: string
  result?: unknown
  error?: { code?: number; message?: string }
}

function parseMessage(raw: unknown): MessageRecord | undefined {
  if (typeof raw !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'object' && parsed !== null ? (parsed as MessageRecord) : undefined
  } catch {
    return undefined
  }
}

export class CdpClient {
  private readonly socket: WebSocket
  private nextId = 1
  private closed = false
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Set<(event: CdpEvent) => void>()

  private constructor(socket: WebSocket) {
    this.socket = socket
    socket.addEventListener('message', (event) => {
      this.handleMessage(parseMessage(event.data as unknown))
    })
    socket.addEventListener('close', () => {
      this.closed = true
      this.rejectAll(new Error('CDP 连接已关闭'))
    })
  }

  static connect(url: string, timeoutMs: number): Promise<CdpClient> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url)
      const timer = setTimeout(() => {
        socket.close()
        reject(new Error('CDP 连接超时'))
      }, timeoutMs)
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(timer)
          resolve(new CdpClient(socket))
        },
        { once: true },
      )
      socket.addEventListener(
        'error',
        () => {
          clearTimeout(timer)
          reject(new Error('CDP 连接失败'))
        },
        { once: true },
      )
    })
  }

  private handleMessage(message: MessageRecord | undefined): void {
    if (message === undefined) return
    if (message.id !== undefined) {
      const pending = this.pending.get(message.id)
      if (pending === undefined) return
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error !== undefined) {
        pending.reject(new Error(message.error.message ?? 'CDP 命令失败'))
      } else {
        pending.resolve(message.result)
      }
      return
    }
    if (message.method !== undefined) {
      for (const listener of this.listeners) {
        listener({ method: message.method, params: message.params, sessionId: message.sessionId })
      }
    }
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
    timeoutMs = 15_000,
  ): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('CDP 连接已关闭'))
    const id = this.nextId
    this.nextId += 1
    const payload = sessionId === undefined ? { id, method, params } : { id, method, params, sessionId }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP 命令超时：${method}`))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      this.socket.send(JSON.stringify(payload))
    })
  }

  onEvent(listener: (event: CdpEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.rejectAll(new Error('CDP 连接已关闭'))
    this.socket.close()
  }
}
