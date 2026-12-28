import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { asRecord } from '../../lib/identity-client.ts'
import type { PlatformGateway } from '../../../api/test/support/platform-gateway.mts'

const amount = (amount: string) => ({ currency: 'CNY', amount })
const version = 'jm-web-v1'
export type Bill = {
  refund?: boolean
  unknown?: boolean
  confirmed: boolean
  submitted: string[]
  priceVersion: string
}
function record(raw: Buffer) {
  const value = asRecord(JSON.parse(raw.toString()))
  if (!value) throw new Error('缺少模型请求')
  return value
}

// 仅模拟中台报价与查账，模型、用量明细和业务账本仍走原测试服务。
export async function withJmBill(upstream: PlatformGateway, bill: Bill): Promise<PlatformGateway> {
  const subjects = new Map<string, string>()
  const quoted = new Set<string>()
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
      sendCost(res, bill, cost[1]!, subjects)
      return
    }
    let body = await bodyOf(req)
    if (path.startsWith('/v1/models/') && body.length) {
      const data = record(body)
      const key = String(data.idempotencyKey)
      if (path === '/v1/models/cost/quote') {
        quoted.add(key)
        res.setHeader('content-type', 'application/json')
        res.end(
          JSON.stringify({
            contractVersion: data.contractVersion,
            traceId: asRecord(data.context)?.traceId,
            quote: bill.unknown
              ? { priceSource: 'unknown', priceVersion: version, estimatedCny: null }
              : { estimatedCny: amount('5.000000'), priceVersion: version },
          }),
        )
        return
      }
      if (data.expectedPriceVersion) body = checkedSubmission(bill, quoted, data, key)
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

function sendCost(res: ServerResponse, bill: Bill, usageId: string, subjects: Map<string, string>) {
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      usageId,
      subjectId: subjects.get(usageId),
      subjectKind: 'model_invocation',
      state: bill.confirmed ? 'confirmed' : 'pending',
      ...(bill.unknown && { priceSource: 'unknown' }),
      estimatedCny: bill.unknown ? null : amount('5.000000'),
      calculatedCny: bill.unknown ? null : amount('3.250000'),
      ...(bill.refund && { refundedCny: amount('1.000000') }),
      chargedCny: bill.confirmed ? amount('3.250000') : null,
      priceVersion: bill.priceVersion,
    }),
  )
}

async function bodyOf(req: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

function checkedSubmission(bill: Bill, quoted: Set<string>, data: Record<string, unknown>, key: string) {
  if (data.expectedPriceVersion !== version || !quoted.has(key)) throw new Error('报价与提交不匹配')
  bill.submitted.push(key)
  delete data.expectedPriceVersion
  return Buffer.from(JSON.stringify(data))
}
