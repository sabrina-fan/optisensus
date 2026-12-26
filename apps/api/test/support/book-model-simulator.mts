import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { isRecord } from './mp-005-simulator-shared.mts'
import { matchesSchema } from './mp-005-simulator-schema.mts'

// Book-only adapter. The shared structured fixture emits {title,items} for unknown schemas.
// Capture the actual HTTP payload first, then use the existing MP-005 fixture for auth,
// replay, metering and the original good, malicious and malformed TSX examples.
export type BookSubmission = {
  idempotencyKey: string
  purpose: string
  profileKey: string
  parameters: unknown
  input: { messages: { role: string; content: string }[]; responseFormat?: { type: string; schema: unknown } }
}

const freeReplies = new WeakMap<BookSubmission[], string[]>()
export function queueFreeReplies(requests: BookSubmission[], ...answers: string[]) {
  freeReplies.set(requests, answers)
}

function freeReceipt(text: string, submission: BookSubmission) {
  if (text === 'not json') return { text }
  const base: unknown = JSON.parse(text)
  assert.ok(isRecord(base))
  const content = submission.input.messages[1]!.content.split('以下 JSON 为数据：\n')[1]!
  const data = JSON.parse(content.split('\n上次创作未通过本机检查')[0]!) as {
    排版指导: { 辅助版式候选: Record<string, string> }
    总镜头: number
  }
  const structured = {
    ...base,
    partner: Object.keys(data.排版指导.辅助版式候选)[0],
    heroBreak: 0,
    shots: Array.from({ length: data.总镜头 }, (_, scene) => ({
      scene,
      role: 'page',
      style: 'home',
      caption: 'plain',
      at: 0,
      hold: 0,
    })),
    beats: [{ scene: 0, frame: 6, sound: 'flip', action: '翻书' }],
  }
  assert.ok(matchesSchema(submission.input.responseFormat!.schema, structured))
  return { text: JSON.stringify(structured), structured }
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

function withFreeOutput(receipt: Record<string, unknown>, submission: BookSubmission) {
  if (!isRecord(receipt.invocation) || receipt.invocation.status !== 'succeeded') return
  const { output } = receipt.invocation
  assert.ok(isRecord(output) && typeof output.text === 'string')
  receipt.invocation.output = freeReceipt(output.text, submission)
}

function simulateReply(
  receipt: Record<string, unknown>,
  submission: BookSubmission,
  requests: BookSubmission[],
) {
  const text = freeReplies.get(requests)?.shift()
  if (text === undefined) return withFreeOutput(receipt, submission)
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
      free = submission
      assert.equal(submission.input.responseFormat?.type, 'json_schema')
      body = JSON.stringify({ ...submission, input: { messages: submission.input.messages } })
    } else body = JSON.stringify(submission)
  }
  const upstream = await fetch(target + request.url, {
    method: request.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body }),
    redirect: 'error',
  })
  const receipt: unknown = await upstream.json()
  assert.ok(isRecord(receipt))
  if (free) simulateReply(receipt, free, requests)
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
