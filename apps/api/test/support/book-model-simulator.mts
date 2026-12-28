import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { isRecord } from './mp-005-simulator-shared.mts'
// Observe the real HTTP payload. Only explicit test faults override a provider receipt.
export type BookSubmission = {
  expectedPriceVersion?: string
  expectedModel?: { modelId: string; configVersion: number }
  idempotencyKey: string
  purpose: string
  profileKey: string
  parameters: unknown
  input: { messages: { role: string; content: string }[]; responseFormat?: { type: string; schema: unknown } }
}

const beforeFree = new WeakMap<BookSubmission[], () => void>()
export function beforeNextFreeSubmit(requests: BookSubmission[], action: () => void) {
  beforeFree.set(requests, action)
}

const freeReplies = new WeakMap<BookSubmission[], string[]>()
export function queueFreeReplies(requests: BookSubmission[], ...answers: string[]) {
  freeReplies.set(requests, answers)
}

function forwardHeaders(request: IncomingMessage) {
  const headers = new Headers()
  for (const [key, value] of Object.entries(request.headers)) {
    if (
      typeof value === 'string' &&
      !['connection', 'content-length', 'host', 'transfer-encoding'].includes(key)
    )
      headers.set(key, value)
  }
  return headers
}

function simulateReply(receipt: Record<string, unknown>, requests: BookSubmission[]) {
  const text = freeReplies.get(requests)?.shift()
  if (text === undefined) return
  assert.ok(isRecord(receipt.invocation) && receipt.invocation.status === 'succeeded')
  receipt.invocation.output = { text }
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  target: string,
  requests: BookSubmission[],
) {
  const headers = forwardHeaders(request)
  let body: string | undefined
  let free: BookSubmission | undefined
  if (request.method === 'POST' && request.url === '/v1/models/invocations') {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    const submission = JSON.parse(Buffer.concat(chunks).toString('utf8')) as BookSubmission
    requests.push(submission)
    if (submission.purpose === 'book.free') {
      beforeFree.get(requests)?.()
      beforeFree.delete(requests)
      free = submission
      assert.equal(submission.input.responseFormat?.type, 'json_schema')
    }
    body = JSON.stringify(submission)
  }
  const upstream = await fetch(target + request.url, {
    method: request.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body }),
    redirect: 'error',
  })
  const receipt: unknown = await upstream.json()
  assert.ok(isRecord(receipt))
  if (free) simulateReply(receipt, requests)
  response.writeHead(upstream.status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(receipt))
}

export async function startBookModelSimulator(target: string) {
  const requests: BookSubmission[] = []
  const server = createServer((req, res) => {
    void handle(req, res, target, requests).catch(() => {
      res.writeHead(502)
      res.end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    requests,
    url: 'http://127.0.0.1:' + address.port,
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
