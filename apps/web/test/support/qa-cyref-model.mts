import { SIM005_VERSION } from '../../../api/test/support/mp-005-simulator-types.mts'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { sha256 } from '../../../api/test/support/mp-005-simulator-params.mts'
import assert from 'node:assert/strict'

const model = {
  provider: 'http',
  profileKey: 'qa-cy-vision',
  modelId: 'cy-vision-offline',
  purpose: 'text.generate',
  configVersion: 1,
}
const profile = {
  ...model,
  displayName: '离线图文研究',
  parameters: {},
  rateLimit: null,
  available: true,
  unavailableReason: null,
  authorization: { authorized: true, state: 'active', expiresAt: null },
  capabilities: ['text.generate', 'vision.analyze'],
}
type Call = {
  idempotencyKey: string
  profileKey: string
  purpose: string
  input: { messages: { role: string; content: unknown }[] }
}
function output(call: Call) {
  const messages = call.input.messages.filter((m) => m.role !== 'assistant')
  const prompt = messages[1]?.content
  const batch = Array.isArray(prompt) ? 0 : messages.length - 2
  if (batch < 2)
    return {
      text: '',
      toolCalls: [
        {
          name: 'shotcraft_video_frames',
          id: 'call-' + batch,
          arguments: { asset: 'reference', seconds: batch === 0 ? [0.2, 0.4, 0.6] : [1.6, 1.8, 2] },
        },
      ],
    }
  const analysis = {
    composition: String(prompt).startsWith('重新制作') ? '主体居中，字幕沿下边缘排列' : '左侧人物，右侧留白',
    typography: '标题粗黑，正文常规',
    palette: '暖橙与深蓝',
    material: '细颗粒纸面',
    motions: [
      {
        from: 0.2,
        to: 0.4,
        path: '画面从左向右平移',
        easing: '匀速进入',
        transition: '淡入标题',
        adaptation: '跟随开头的风声',
      },
      {
        from: 1.6,
        to: 1.8,
        path: '镜头向树叶推近',
        easing: '减速停留',
        transition: '叠化衔接',
        adaptation: '强调摇动的树叶',
      },
    ],
  }
  return { text: JSON.stringify(analysis) }
}
export async function startVisionFixture() {
  const calls: Call[] = []
  const receipts = new Map<string, string>()
  let unavailable = false
  let fail = false
  function lookup(url: URL, res: ServerResponse) {
    const saved = receipts.get(url.searchParams.get('idempotencyKey') ?? '')
    if (unavailable) res.writeHead(503).end()
    else if (saved) res.end(saved)
    else res.writeHead(404).end()
  }
  async function respond(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const common = { contractVersion: SIM005_VERSION, traceId: 'qa-cy-vision' }
    res.setHeader('Content-Type', 'application/json')
    if (url.pathname === '/v1/models/capabilities') {
      res.end(JSON.stringify({ ...common, profiles: profilesFor(url) }))
      return
    }
    if (url.pathname === '/v1/models/invocations/lookup') {
      lookup(url, res)
      return
    }
    if (url.pathname !== '/v1/models/invocations' || req.method !== 'POST') {
      res.writeHead(404).end()
      return
    }
    const call = await bodyOf(req)
    calls.push(call)
    const result = fail ? { text: '' } : output(call)
    fail = false
    const receipt = invocation(common, call, result, calls.length)
    receipts.set(call.idempotencyKey, receipt)
    if (unavailable) res.writeHead(503).end()
    else res.writeHead(202).end(receipt)
  }
  const server = createServer((req, res) => {
    void respond(req, res).catch(() => res.writeHead(500).end())
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return {
    url: 'http://127.0.0.1:' + address.port,
    calls,
    interrupt(value: boolean) {
      unavailable = value
    },
    failNext() {
      fail = true
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

function invocation(
  common: { contractVersion: string; traceId: string },
  call: Call,
  result: ReturnType<typeof output>,
  index: number,
) {
  const now = new Date().toISOString()
  return JSON.stringify({
    ...common,
    replayed: false,
    invocation: {
      ...model,
      invocationId: 'cy-test-' + index,
      usageId: null,
      status: 'succeeded',
      parameters: {},
      credentialAlias: 'offline',
      providerRequestId: null,
      cancelRequested: false,
      inputDigest: sha256(call.input),
      output: result,
      error: null,
      usage: null,
      stream: null,
      createdAt: now,
      updatedAt: now,
      completedAt: now,
    },
  })
}

async function bodyOf(req: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer))
  return JSON.parse(Buffer.concat(chunks).toString()) as Call
}

function profilesFor(url: URL) {
  return url.searchParams.get('purpose') === 'text.generate' ? [profile] : []
}
