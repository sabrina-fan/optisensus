import assert from 'node:assert/strict'
import { createServer } from 'node:http'

export type Observation = {
  method?: string
  url?: string
  cookie?: string
  contentType?: string
  origin?: string
  userAgent?: string
  lastEventId?: string
  body: string
}

export async function withUpstream(
  reply: (observation: Observation) => {
    status: number
    headers?: Record<string, string | string[]>
    body?: string
  },
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  let observation: Observation = { body: '' }
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      observation = {
        ...(request.method ? { method: request.method } : {}),
        ...(request.url ? { url: request.url } : {}),
        ...(typeof request.headers.cookie === 'string' ? { cookie: request.headers.cookie } : {}),
        ...(typeof request.headers['content-type'] === 'string'
          ? { contentType: request.headers['content-type'] }
          : {}),
        ...(typeof request.headers.origin === 'string' ? { origin: request.headers.origin } : {}),
        ...(typeof request.headers['user-agent'] === 'string'
          ? { userAgent: request.headers['user-agent'] }
          : {}),
        ...(typeof request.headers['last-event-id'] === 'string'
          ? { lastEventId: request.headers['last-event-id'] }
          : {}),
        body: Buffer.concat(chunks).toString('utf8'),
      }
      const result = reply(observation)
      response.writeHead(result.status, result.headers ?? { 'Content-Type': 'application/json' })
      response.end(result.body ?? '')
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert(address && typeof address === 'object')
  const previous = process.env.OPTISENSUS_API_BASE_URL
  process.env.OPTISENSUS_API_BASE_URL = `http://127.0.0.1:${address.port}`
  try {
    await run(process.env.OPTISENSUS_API_BASE_URL)
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = previous
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

export function jsonRequest(path: string, init?: RequestInit): Request {
  return new Request(`http://127.0.0.1${path}`, init)
}
