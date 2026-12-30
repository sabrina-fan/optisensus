import { lookup } from 'node:dns/promises'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'

const DEFAULT_USER_AGENT = 'Optisensus-CY-CC0/1.0'
const DEFAULT_ACCEPT = 'text/html,audio/wav,audio/mpeg'

type ControlledHeaderValue = string | readonly string[] | undefined
export type ControlledHeaders = Record<string, ControlledHeaderValue>

export type ControlledRawResponse = {
  statusCode: number
  headers: ControlledHeaders
  body: AsyncIterable<Uint8Array>
  destroy(): void
}

export type ControlledRequest = {
  url: URL
  address: string
  servername: string
  port: number
  path: string
  headers: Readonly<Record<string, string>>
  signal: AbortSignal
  connectTimeoutMs: number
}

export type ControlledTransport = {
  request(input: ControlledRequest): Promise<ControlledRawResponse>
}

type ControlledDnsAddress = { address: string; family: 4 | 6 }

export type ControlledHttpsConfig = {
  allowedOrigins: readonly string[]
  dnsLookup: (host: string) => Promise<readonly ControlledDnsAddress[]>
  transport: ControlledTransport
  connectTimeoutMs: number
  totalTimeoutMs: number
  maxResponseBytes: number
  maxConcurrency: number
  userAgent?: string
  accept?: string
}

export type ControlledResponse = {
  url: string
  status: number
  headers: ControlledHeaders
  bytes: Buffer
  text: string
}

export type ControlledNetworkErrorCode =
  | 'origin_not_allowed'
  | 'address_not_public'
  | 'dns_failed'
  | 'connect_timeout'
  | 'total_timeout'
  | 'response_too_large'
  | 'encoding_forbidden'
  | 'redirect_forbidden'
  | 'http_status'
  | 'network_failed'

export class ControlledNetworkError extends Error {
  override readonly name = 'ControlledNetworkError'
  readonly code: ControlledNetworkErrorCode
  readonly status?: number

  constructor(code: ControlledNetworkErrorCode, message: string, status?: number) {
    super(message)
    this.code = code
    if (status !== undefined) this.status = status
  }
}

function normalizedOrigin(value: string): string {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error('受控来源必须是 HTTPS 根地址')
  return url.origin
}

const excluded = new BlockList()
const reservedV4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
]
for (const [address, prefix] of reservedV4) excluded.addSubnet(address, prefix)
excluded.addSubnet('2001::', 23, 'ipv6')
excluded.addSubnet('2001:db8::', 32, 'ipv6')
excluded.addSubnet('2002::', 16, 'ipv6')
excluded.addSubnet('3fff::', 20, 'ipv6')
export function isPublicNetworkAddress(address: string) {
  if (isIP(address) === 4) return !excluded.check(address)
  return (
    isIP(address) === 6 &&
    /^[23][a-f0-9]{3}:/iu.test(address) &&
    !address.includes('%') &&
    !excluded.check(address, 'ipv6')
  )
}

class Semaphore {
  private active = 0
  private readonly waiting: (() => void)[] = []
  private readonly limit: number

  constructor(limit: number) {
    this.limit = limit
  }

  async acquire(): Promise<() => void> {
    if (this.active < this.limit) {
      this.active += 1
      return this.release.bind(this)
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve))
    return this.release.bind(this)
  }

  private release(): void {
    const next = this.waiting.shift()
    if (next) {
      next()
      return
    }
    this.active -= 1
  }
}

function normalizedHeaderValue(headers: ControlledHeaders, name: string): string | undefined {
  const value = headers[name.toLowerCase()]
  if (typeof value === 'string') return value.trim().toLowerCase()
  if (Array.isArray(value)) return value.join(',').trim().toLowerCase()
  return undefined
}

function defaultTransport(): ControlledTransport {
  return {
    request(input) {
      return new Promise<ControlledRawResponse>((resolve, reject) => {
        const request = httpsRequest(
          {
            hostname: input.address,
            port: input.port,
            path: input.path,
            method: 'GET',
            servername: input.servername,
            headers: input.headers,
            agent: false,
            rejectUnauthorized: true,
            signal: input.signal,
          },
          (response) => {
            clearTimeout(timer)
            resolve({
              statusCode: response.statusCode ?? 0,
              headers: response.headers,
              body: response,
              destroy: () => response.destroy(),
            })
          },
        )
        const timer = setTimeout(
          () => request.destroy(new ControlledNetworkError('connect_timeout', '连接超时')),
          input.connectTimeoutMs,
        )
        request.once('socket', (socket) => socket.once('secureConnect', () => clearTimeout(timer)))
        request.once('error', (error) => {
          clearTimeout(timer)
          reject(error)
        })
        request.end()
      })
    },
  }
}

export class ControlledHttpsClient {
  private readonly origins: ReadonlySet<string>
  private readonly slots: Semaphore
  private readonly config: ControlledHttpsConfig

  constructor(config: ControlledHttpsConfig) {
    if (!Number.isSafeInteger(config.maxConcurrency) || config.maxConcurrency < 1)
      throw new Error('maxConcurrency 必须为正整数')
    if (!Number.isSafeInteger(config.maxResponseBytes) || config.maxResponseBytes < 1)
      throw new Error('maxResponseBytes 必须为正整数')
    if (
      config.connectTimeoutMs < 1 ||
      config.totalTimeoutMs < 1 ||
      config.totalTimeoutMs < config.connectTimeoutMs
    )
      throw new Error('网络超时配置无效')
    this.config = config
    this.origins = new Set(config.allowedOrigins.map(normalizedOrigin))
    this.slots = new Semaphore(config.maxConcurrency)
  }

  static production(overrides: Partial<ControlledHttpsConfig> = {}): ControlledHttpsClient {
    return new ControlledHttpsClient({
      allowedOrigins: ['https://opengameart.org'],
      dnsLookup: async (host) =>
        (await lookup(host, { all: true, verbatim: true })).map((entry) => ({
          address: entry.address,
          family: entry.family === 6 ? 6 : 4,
        })),
      transport: defaultTransport(),
      connectTimeoutMs: 3_000,
      totalTimeoutMs: 8_000,
      maxResponseBytes: 4 * 1024 * 1024,
      maxConcurrency: 4,
      ...overrides,
    })
  }

  async get(target: string | URL): Promise<ControlledResponse> {
    const url = target instanceof URL ? new URL(target.href) : new URL(target)
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      (url.port !== '' && url.port !== '443') ||
      !this.origins.has(url.origin)
    ) {
      throw new ControlledNetworkError('origin_not_allowed', '请求来源不在受控 HTTPS 名单内')
    }
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new ControlledNetworkError('total_timeout', '请求总时长超时')
        controller.abort(error)
        reject(error)
      }, this.config.totalTimeoutMs)
    })
    try {
      return await Promise.race([this.execute(url, controller, deadline), deadline])
    } finally {
      clearTimeout(timer)
    }
  }

  private async execute(url: URL, controller: AbortController, deadline: Promise<never>) {
    const release = await this.slots.acquire()
    try {
      controller.signal.throwIfAborted()
      const address = await Promise.race([this.resolveAddress(url.hostname), deadline])
      controller.signal.throwIfAborted()
      return await this.download(url, address, controller)
    } finally {
      release()
    }
  }

  private async resolveAddress(host: string) {
    let addresses: readonly ControlledDnsAddress[]
    try {
      addresses = await this.config.dnsLookup(host)
    } catch {
      throw new ControlledNetworkError('dns_failed', '来源域名解析失败')
    }
    if (!addresses.length) throw new ControlledNetworkError('dns_failed', '来源域名没有可用地址')
    if (addresses.some((entry) => !isPublicNetworkAddress(entry.address)))
      throw new ControlledNetworkError('address_not_public', '来源域名解析到非公网地址')
    return addresses[0]!.address
  }

  private async download(
    url: URL,
    address: string,
    controller: AbortController,
  ): Promise<ControlledResponse> {
    let response: ControlledRawResponse | undefined
    let responseConsumed = false
    try {
      const headers: Record<string, string> = {
        Host: url.hostname,
        'User-Agent': this.config.userAgent ?? DEFAULT_USER_AGENT,
        Accept: this.config.accept ?? DEFAULT_ACCEPT,
        'Accept-Encoding': 'identity',
      }
      response = await this.config.transport.request({
        url,
        address,
        servername: url.hostname,
        port: 443,
        path: url.pathname + url.search,
        headers,
        signal: controller.signal,
        connectTimeoutMs: this.config.connectTimeoutMs,
      })
      checkResponse(response)
      const bytes = await readBody(response, this.config.maxResponseBytes, controller.signal)
      responseConsumed = true
      return {
        url: url.href,
        status: response.statusCode,
        headers: response.headers,
        bytes,
        text: bytes.toString('utf8'),
      }
    } catch (error) {
      if (error instanceof ControlledNetworkError) throw error
      if (controller.signal.aborted)
        throw controller.signal.reason instanceof ControlledNetworkError
          ? controller.signal.reason
          : new ControlledNetworkError('total_timeout', '请求总时长超时')
      throw new ControlledNetworkError(
        'network_failed',
        error instanceof Error ? error.message : '网络请求失败',
      )
    } finally {
      if (!responseConsumed) response?.destroy()
    }
  }
}

function checkResponse(response: ControlledRawResponse) {
  if (response.statusCode >= 300 && response.statusCode < 400)
    throw new ControlledNetworkError('redirect_forbidden', '受控客户端禁止重定向')
  if (response.statusCode < 200 || response.statusCode >= 300)
    throw new ControlledNetworkError('http_status', '来源返回非成功状态', response.statusCode)
  const encoding = normalizedHeaderValue(response.headers, 'content-encoding')
  if (encoding && encoding !== 'identity')
    throw new ControlledNetworkError('encoding_forbidden', '不接受压缩响应')
}
function declaredSize(response: ControlledRawResponse, max: number) {
  const lengthText = normalizedHeaderValue(response.headers, 'content-length')
  let declaredLength: number | undefined
  if (lengthText !== undefined) {
    const length = Number(lengthText)
    if (!/^\d+$/u.test(lengthText) || !Number.isSafeInteger(length) || length < 0)
      throw new ControlledNetworkError('response_too_large', '响应长度无效')
    if (length > max) throw new ControlledNetworkError('response_too_large', '响应超过大小上限')
    declaredLength = length
  }
  return declaredLength
}
async function readBody(response: ControlledRawResponse, max: number, signal: AbortSignal) {
  const declaredLength = declaredSize(response, max)
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of response.body) {
    if (signal.aborted) throw signal.reason
    total += chunk.byteLength
    if (total > max) throw new ControlledNetworkError('response_too_large', '响应超过大小上限')
    chunks.push(Buffer.from(chunk))
  }

  if (declaredLength !== undefined && total !== declaredLength)
    throw new ControlledNetworkError('network_failed', '响应长度与 Content-Length 不符')
  const bytes = Buffer.concat(chunks, total)
  return bytes
}
