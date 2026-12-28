import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { QaLoadSetup } from './support/qa-load-environment-setup.mts'
import type { JsonRecord, VendorCall, VendorReply } from './qa-ic-ai-runtime-types.mts'

type VendorState = {
  readonly secret: string
  readonly calls: VendorCall[]
  readonly scripts: VendorReply[]
  sequence: number
}

async function readBody(request: IncomingMessage): Promise<JsonRecord | null> {
  const chunks: Buffer[] = []
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text) return null
  const parsed: unknown = JSON.parse(text)
  assert.ok(parsed && typeof parsed === 'object' && !Array.isArray(parsed), '模拟百炼请求体必须是对象')
  return parsed as JsonRecord
}

function sendJson(response: ServerResponse, status: number, body: JsonRecord): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

function isAccepted(
  method: string | undefined,
  path: string,
  authorization: string | undefined,
  secret: string,
  body: JsonRecord | null,
): boolean {
  return (
    method === 'POST' && path === '/chat/completions' && authorization === `Bearer ${secret}` && body !== null
  )
}

async function respond(
  state: VendorState,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const path = request.url ?? '/'
  const authorization = request.headers.authorization
  const body = request.method === 'POST' ? await readBody(request).catch(() => null) : null
  const accepted = isAccepted(request.method, path, authorization, state.secret, body)
  state.calls.push({ method: request.method ?? '', path, authorization, body, accepted })
  if (!accepted) return sendJson(response, 403, { error: 'rejected' })
  const scripted = state.scripts.shift()
  if (!scripted) return sendJson(response, 500, { error: 'unscripted' })
  await scripted.beforeReply?.()
  const id = scripted.id ?? `qa-ic-ai-vendor-${++state.sequence}`
  sendJson(response, scripted.status ?? 200, { id, ...scripted.body })
}

export async function startVendor(s: QaLoadSetup) {
  const state: VendorState = {
    secret: randomBytes(24).toString('hex'),
    calls: [],
    scripts: [],
    sequence: 0,
  }
  const server = createServer((request, response) => {
    void respond(state, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: 'fixture' }))
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  s.defer(async () => {
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    secret: state.secret,
    calls: state.calls,
    script: (...replies: VendorReply[]) => {
      state.scripts.push(...replies)
    },
  }
}
