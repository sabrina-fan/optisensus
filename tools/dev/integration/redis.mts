import { connect, type Socket } from 'node:net'
import { IntegrationError, assertLoopbackUrl } from './safety.mts'

const COMMAND_TIMEOUT_MS = 5000

type ParsedReply = { value: unknown; next: number; error?: IntegrationError }

function encodeCommand(args: readonly string[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`]
  for (const arg of args) parts.push(`$${Buffer.byteLength(arg)}\r\n${arg}\r\n`)
  return Buffer.from(parts.join(''), 'utf8')
}

function findCrlf(buffer: Buffer, from: number): number {
  for (let index = from; index < buffer.length - 1; index += 1) {
    if (buffer[index] === 13 && buffer[index + 1] === 10) return index
  }
  return -1
}

function parseArray(buffer: Buffer, offset: number, count: number): ParsedReply | undefined {
  const items: unknown[] = []
  let cursor = offset
  for (let index = 0; index < count; index += 1) {
    const item = parseReply(buffer, cursor)
    if (item === undefined) return undefined
    if (item.error !== undefined) return item
    items.push(item.value)
    cursor = item.next
  }
  return { value: items, next: cursor }
}

function parseReply(buffer: Buffer, offset: number): ParsedReply | undefined {
  if (offset >= buffer.length) return undefined
  const kind = String.fromCharCode(buffer[offset] ?? 0)
  const end = findCrlf(buffer, offset + 1)
  if (end === -1) return undefined
  const line = buffer.toString('utf8', offset + 1, end)
  if (kind === '+') return { value: line, next: end + 2 }
  if (kind === '-') return { value: null, next: end + 2, error: new IntegrationError('REDIS_ERROR', line) }
  if (kind === ':') return { value: Number(line), next: end + 2 }
  if (kind === '$') return parseBulk(buffer, line, end + 2)
  if (kind === '*') {
    const count = Number(line)
    if (count === -1) return { value: null, next: end + 2 }
    return parseArray(buffer, end + 2, count)
  }
  throw new IntegrationError('REDIS_PROTOCOL_ERROR', '无法解析 Redis 响应')
}

function parseBulk(buffer: Buffer, line: string, start: number): ParsedReply | undefined {
  const length = Number(line)
  if (length === -1) return { value: null, next: start }
  const stop = start + length
  if (buffer.length < stop + 2) return undefined
  return { value: buffer.subarray(start, stop).toString('utf8'), next: stop + 2 }
}

export class RedisConnection {
  private buffer: Buffer = Buffer.alloc(0)
  private queue: Promise<unknown> = Promise.resolve()

  private readonly socket: Socket

  private constructor(socket: Socket) {
    this.socket = socket
  }

  static async connect(redisUrl: string): Promise<RedisConnection> {
    const url = assertLoopbackUrl(redisUrl, 'redis')
    const host = url.hostname.replace(/^\[|\]$/gu, '')
    const port = url.port ? Number(url.port) : 6379
    const socket = await openSocket(host, port)
    const connection = new RedisConnection(socket)
    try {
      const password = decodeURIComponent(url.password)
      if (password.length > 0) await connection.command('AUTH', password)
      const database = url.pathname.replace(/^\/+/u, '')
      if (database.length > 0) await connection.command('SELECT', database)
      return connection
    } catch (error) {
      connection.close()
      throw error
    }
  }

  command(...args: string[]): Promise<unknown> {
    const task = this.queue.then(() => this.roundTrip(args))
    this.queue = task.catch(() => undefined)
    return task
  }

  private roundTrip(args: string[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        reject(new IntegrationError('REDIS_TIMEOUT', 'Redis 命令超时'))
      }, COMMAND_TIMEOUT_MS)
      const cleanup = () => {
        clearTimeout(timer)
        this.socket.off('data', onData)
        this.socket.off('error', onError)
        this.socket.off('close', onClose)
      }
      const onError = (error: Error) => {
        cleanup()
        reject(new IntegrationError('REDIS_UNAVAILABLE', `Redis 连接错误：${error.message}`))
      }
      const onClose = () => {
        cleanup()
        reject(new IntegrationError('REDIS_UNAVAILABLE', 'Redis 连接已关闭'))
      }
      const onData = (chunk: Buffer) => {
        this.buffer = Buffer.concat([this.buffer, chunk])
        try {
          const parsed = parseReply(this.buffer, 0)
          if (parsed === undefined) return
          cleanup()
          this.buffer = this.buffer.subarray(parsed.next)
          if (parsed.error !== undefined) reject(parsed.error)
          else resolve(parsed.value)
        } catch (error) {
          cleanup()
          reject(error)
        }
      }
      this.socket.on('data', onData)
      this.socket.on('error', onError)
      this.socket.on('close', onClose)
      this.socket.write(encodeCommand(args))
    })
  }

  async scanKeys(pattern: string): Promise<string[]> {
    let cursor = '0'
    const keys = new Set<string>()
    do {
      const reply = await this.command('SCAN', cursor, 'MATCH', pattern, 'COUNT', '200')
      if (!Array.isArray(reply) || reply.length !== 2 || !Array.isArray(reply[1])) {
        throw new IntegrationError('REDIS_PROTOCOL_ERROR', 'Redis SCAN 响应异常')
      }
      cursor = String(reply[0])
      for (const entry of reply[1]) keys.add(String(entry))
    } while (cursor !== '0')
    return [...keys].sort()
  }

  async deleteKeys(keys: readonly string[]): Promise<number> {
    let deleted = 0
    for (let index = 0; index < keys.length; index += 100) {
      const batch = keys.slice(index, index + 100)
      if (batch.length === 0) continue
      const count = await this.command('DEL', ...batch)
      deleted += typeof count === 'number' ? count : 0
    }
    return deleted
  }

  close(): void {
    this.socket.destroy()
  }
}

function openSocket(host: string, port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port })
    let settled = false
    socket.once('error', (error) => {
      if (settled) return
      settled = true
      reject(new IntegrationError('REDIS_UNAVAILABLE', `Redis 连接失败：${error.message}`))
    })
    socket.once('connect', () => {
      settled = true
      resolve(socket)
    })
  })
}
