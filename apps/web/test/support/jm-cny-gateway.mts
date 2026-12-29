import { decimalFromMicros } from '../../lib/cny.ts'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { asRecord } from '../../lib/identity-client.ts'
import type { PlatformGateway } from '../../../api/test/support/platform-gateway.mts'

const amount = (amount: string) => ({ currency: 'CNY', amount })
const version = 'jm-web-v1'
type Price = { source: 'admin' | 'provider' | 'unknown'; estimate: string | null; charge: string }
export type Bill = {
  perSecond?: boolean
  quoteVersion?: string
  refund?: string | null
  prices?: Record<string, Price>
  orderKey?: (subjectId: string) => string | undefined
  unknown?: boolean
  confirmed: boolean
  submitted: string[]
  priceVersion: string
}
// 按合成视频价目报价，供应商回执每单确认 0.000080 元。
export function videoBill(): Bill {
  return { perSecond: true, confirmed: true, submitted: [], priceVersion: version }
}

function videoPrice(data: Record<string, unknown>): Price {
  const resolution = asRecord(asRecord(data.input)?.generation)?.resolution
  const duration = asRecord(data.parameters)?.durationSec
  const primary = asRecord(data.expectedModel)?.modelId === 'synthetic-video-v1'
  const rate = primary ? (resolution === '480p' ? 9 : 20) : resolution === '480p' ? 50 : 100
  if (typeof duration !== 'number') throw new Error('缺少报价时长')
  const seconds = duration
  return { source: 'provider', estimate: decimalFromMicros(BigInt(rate * seconds)), charge: '0.000080' }
}

function record(raw: Buffer) {
  const value = asRecord(JSON.parse(raw.toString()))
  if (!value) throw new Error('缺少模型请求')
  return value
}

// 仅模拟中台报价与查账，模型、用量明细和业务账本仍走原测试服务。
export async function withJmBill(upstream: PlatformGateway, bill: Bill): Promise<PlatformGateway> {
  const subjects = new Map<string, string>()
  const quoted = new Map<string, Price | undefined>()
  const orders = new Map<string, Price | undefined>()
  function readOrder(subject: string | undefined) {
    const key = subject && bill.orderKey?.(subject)
    return key ? orders.get(key) : undefined
  }
  const server = createServer((req, res) => {
    void serve(req, res).catch(() => {
      res.writeHead(502)
      res.end()
    })
  })
  async function serve(req: IncomingMessage, res: ServerResponse) {
    const path = req.url ?? '/'
    const cost = /^\/v1\/usage\/([^/]+)\/cost$/u.exec(path)
    if (cost) {
      const subject = subjects.get(cost[1]!)
      sendCost(res, bill, cost[1]!, subject, readOrder(subject))
      return
    }
    let body = await bodyOf(req)
    if (path.startsWith('/v1/models/') && body.length) {
      const data = record(body)
      const key = String(data.idempotencyKey)
      if (path === '/v1/models/cost/quote') {
        replyQuote(bill, quoted, res, data, key)
        return
      }
      if (data.expectedPriceVersion) {
        body = checkedSubmission(bill, quoted, data, key)
        if (!orders.has(key)) orders.set(key, quoted.get(key))
      }
    }
    await forward(upstream.url, req, res, body, subjects)
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('本地核价端口不可用')
  return {
    url: 'http://127.0.0.1:' + address.port,
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await upstream.close()
    },
  }
}

function replyQuote(
  bill: Bill,
  quoted: Map<string, Price | undefined>,
  res: ServerResponse,
  data: Record<string, unknown>,
  key: string,
) {
  const price = bill.perSecond
    ? videoPrice(data)
    : bill.prices?.[String(asRecord(asRecord(data.input)?.generation)?.resolution)]
  quoted.set(key, price)
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      contractVersion: data.contractVersion,
      traceId: asRecord(data.context)?.traceId,
      quote: quoteOf(bill, price),
    }),
  )
}

async function forward(
  base: string,
  req: IncomingMessage,
  res: ServerResponse,
  body: Buffer,
  subjects: Map<string, string>,
) {
  const path = req.url ?? '/'
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string' && !['host', 'connection', 'content-length', 'transfer-encoding'].includes(k))
      headers.set(k, v)
  }
  const response = await fetch(base + path, {
    method: req.method ?? 'GET',
    headers,
    redirect: 'manual',
    ...(body.length ? { body: new Uint8Array(body) } : {}),
  })
  const payload = Buffer.from(await response.arrayBuffer())
  const detail = /^\/v1\/usage\/([^/]+)\/detail$/u.exec(path)
  if (detail && response.ok) subjects.set(detail[1]!, String(record(payload).subjectId))
  res.writeHead(response.status, {
    'content-type': response.headers.get('content-type') ?? 'application/json',
  })
  res.end(payload)
}

function quoteOf(bill: Bill, price?: Price) {
  const priceSource = price?.source ?? (bill.unknown ? 'unknown' : undefined)
  const estimatedCny = priceSource === 'unknown' ? null : amount(price?.estimate ?? '5.000000')
  return { priceSource, estimatedCny, priceVersion: bill.quoteVersion ?? version }
}

function sendCost(
  res: ServerResponse,
  bill: Bill,
  usageId: string,
  subjectId: string | undefined,
  price?: Price,
) {
  const quote = quoteOf(bill, price)
  if (bill.perSecond && !price) throw new Error('缺少原单报价')
  const charge = amount(price?.charge ?? '3.250000')
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      usageId,
      subjectId,
      subjectKind: 'model_invocation',
      state: bill.confirmed ? 'confirmed' : 'pending',
      ...quote,
      calculatedCny: quote.estimatedCny ? charge : null,
      ...(bill.refund && { refundedCny: amount(bill.refund) }),
      chargedCny: bill.confirmed ? charge : null,
      priceVersion: bill.priceVersion,
    }),
  )
}

async function bodyOf(req: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

function checkedSubmission(
  bill: Bill,
  quoted: Map<string, Price | undefined>,
  data: Record<string, unknown>,
  key: string,
) {
  if (data.expectedPriceVersion !== (bill.quoteVersion ?? version) || !quoted.has(key))
    throw new Error('报价与提交不匹配')
  bill.submitted.push(key)
  delete data.expectedPriceVersion
  return Buffer.from(JSON.stringify(data))
}
