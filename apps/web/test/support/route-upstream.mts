import assert from 'node:assert/strict'
import { createServer, type IncomingHttpHeaders, type IncomingMessage } from 'node:http'

export type Observation = {
  method?: string
  url?: string
  cookie?: string
  contentType?: string
  origin?: string
  userAgent?: string
  lastEventId?: string
  range?: string
  body: string
}

function headerOf(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name]
  return typeof value === 'string' ? value : undefined
}

function optional(key: keyof Observation, value: string | undefined): Record<string, string> {
  return value === undefined ? {} : { [key]: value }
}

function observationOf(request: IncomingMessage, chunks: Buffer[]): Observation {
  const headers = request.headers
  return {
    ...optional('method', request.method),
    ...optional('url', request.url),
    ...optional('cookie', headerOf(headers, 'cookie')),
    ...optional('contentType', headerOf(headers, 'content-type')),
    ...optional('origin', headerOf(headers, 'origin')),
    ...optional('userAgent', headerOf(headers, 'user-agent')),
    ...optional('lastEventId', headerOf(headers, 'last-event-id')),
    ...optional('range', headerOf(headers, 'range')),
    body: Buffer.concat(chunks).toString('utf8'),
  } as Observation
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
      observation = observationOf(request, chunks)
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
