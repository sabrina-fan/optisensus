import assert from 'node:assert/strict'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { isRecord } from './mp-005-simulator-shared.mts'

const fusion = {
  palette: { bg: '#fffdda', paper: '#ffffff', ink: '#202020', accent: '#224488' },
  scenePlan: ['page-turn', 'step-route'].map((motion, i) => ({
    id: 'scene-' + (i + 1),
    title: '合成版式',
    reason: '图书',
    motion,
    sourceIds: ['OPUS-001'],
  })),
}
// 保留本地 MP-005 的鉴权、档案和调用记录，只替换成功的模型示例输出。
async function reply(up: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = []
  for await (const chunk of up) chunks.push(chunk)
  const body: unknown = JSON.parse(Buffer.concat(chunks).toString())
  assert.ok(isRecord(body) && isRecord(body.invocation) && body.invocation.status === 'succeeded')
  body.invocation.output = { text: JSON.stringify(fusion) }
  res.writeHead(up.statusCode!, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
export async function layoutGateway(mediaUrl: string) {
  let url = ''
  let lost = false
  let before: (() => void) | undefined
  const server = createServer((req, res) => {
    const target = req.url?.startsWith('/v3/') || req.url?.startsWith('/v2/') ? mediaUrl : url
    if (req.method === 'POST' && req.url === '/v1/models/invocations') {
      before?.()
      before = undefined
    }
    const upstream = request(target + req.url, { method: req.method, headers: req.headers }, (up) => {
      if (lost && req.url?.startsWith('/v1/models/invocations')) {
        up.resume()
        res.destroy()
        return
      }
      if (
        req.url === '/v1/models/invocations' &&
        req.method === 'POST' &&
        [200, 202].includes(up.statusCode!)
      ) {
        void reply(up, res).catch(() => res.destroy())
        return
      }
      res.writeHead(up.statusCode!, up.headers)
      up.pipe(res)
    })
    upstream.on('error', () => res.destroy())
    req.pipe(upstream)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    url: 'http://127.0.0.1:' + address.port,
    beforeInvocation(callback: () => void) {
      before = callback
    },
    dropReceipts(value: boolean) {
      lost = value
    },
    connect(target: string) {
      assert.match(target, /^http:\/\/127\.0\.0\.1:\d+$/u)
      url = target
    },
    async close() {
      server.closeAllConnections()
      server.close()
      await once(server, 'close')
    },
  }
}
import { sha256 } from './mp-005-simulator-params.mts'
export const profile = {
  purpose: 'book.layout',
  profileKey: 'book-layout-default',
  configVersion: 1,
  available: true,
  parameters: { reasoningEffort: { type: 'string' } },
  modelId: 'vision-model',
  provider: 'bailian',
  unavailableReason: null,
  capabilities: ['text.generate', 'vision.analyze'],
  authorization: { state: 'active', authorized: true, expiresAt: null },
}
export type Request = {
  profileKey: string
  parameters: Record<string, unknown>
  idempotencyKey: string
  input: { messages: { role: string; content: unknown }[] }
}
export function gatewayFixture(requests: Request[], answers: unknown[]) {
  return {
    listCapabilities: () => [profile],
    forModel: () => ({
      submitInvocation: (_: unknown, request: Request) => {
        requests.push(request)
        return {
          invocation: {
            ...profile,
            status: 'succeeded',
            inputDigest: sha256(request.input),
            invocationId: 'i',
            output: { text: JSON.stringify(answers[(requests.length - 1) % answers.length]) },
          },
        }
      },
    }),
  }
}

export function finalUserText(request: Request) {
  const user = request.input.messages.at(-1)
  assert.equal(user?.role, 'user')
  const parts = user?.content
  assert.ok(Array.isArray(parts))
  const finalPart: unknown = parts.at(-1)
  assert.ok(isRecord(finalPart) && finalPart.type === 'text' && typeof finalPart.text === 'string')
  return finalPart.text
}
