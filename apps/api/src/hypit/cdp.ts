import type { Readable, Writable } from 'node:stream'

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

type CdpTransport = {
  send(payload: string): void
  close(): void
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
  private readonly transport: CdpTransport
  private nextId = 1
  private closed = false
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Set<(event: CdpEvent) => void>()

  private constructor(transport: CdpTransport) {
    this.transport = transport
  }

  private handleText(text: string): void {
    this.handleMessage(parseMessage(text))
  }

  private handleClosed(): void {
    if (this.closed) return
    this.closed = true
    this.rejectAll(new Error('CDP 连接已关闭'))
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
          const client = new CdpClient({
            send: (payload) => socket.send(payload),
            close: () => socket.close(),
          })
          socket.addEventListener('message', (event) => {
            client.handleText(event.data as string)
          })
          socket.addEventListener('close', () => {
            client.handleClosed()
          })
          resolve(client)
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

  static fromPipe(readable: Readable, writable: Writable): CdpClient {
    let pending: Buffer<ArrayBufferLike> = Buffer.alloc(0)
    const client = new CdpClient({
      send: (payload) => {
        writable.write(`${payload}\0`)
      },
      close: () => {
        writable.end()
        readable.destroy()
      },
    })
    readable.on('data', (chunk: Buffer) => {
      pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk])
      let boundary = pending.indexOf(0)
      while (boundary !== -1) {
        const text = pending.subarray(0, boundary).toString('utf8')
        pending = pending.subarray(boundary + 1)
        if (text.length > 0) client.handleText(text)
        boundary = pending.indexOf(0)
      }
    })
    readable.on('end', () => {
      client.handleClosed()
    })
    readable.on('close', () => {
      client.handleClosed()
    })
    readable.on('error', () => {
      client.handleClosed()
    })
    writable.on('error', () => {
      client.handleClosed()
    })
    return client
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
      try {
        this.transport.send(JSON.stringify(payload))
      } catch (error) {
        this.pending.delete(id)
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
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
    this.transport.close()
  }
}
