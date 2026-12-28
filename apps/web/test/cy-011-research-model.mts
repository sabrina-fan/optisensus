import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { identity, keyPair } from './support/identity-fixtures.mts'
import { startMp005Simulator } from '../../api/test/support/mp-005-simulator.mts'

// 保留模拟网关鉴权、受理与幂等，按调用号补上本书的合成引用。
export async function researchModel() {
  const sim = await startMp005Simulator({
    ...identity,
    environment: 'test',
    publicKey: keyPair.publicKey,
    baseScope: identity.scope,
  })
  const outputs = new Map<string, string>()
  let next: string | undefined
  async function submit(req: IncomingMessage, res: ServerResponse) {
    const reply = await forward(req, sim.url)
    const result = (await reply.json()) as {
      invocation?: { invocationId: string; status: string; output: unknown }
    }
    const entry = result.invocation
    if (entry?.status === 'succeeded') {
      if (next && req.method === 'POST' && !outputs.has(entry.invocationId)) {
        outputs.set(entry.invocationId, next)
        next = undefined
      }
      const text = outputs.get(entry.invocationId)
      if (text) entry.output = { text }
    }
    res.writeHead(reply.status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(result))
  }
  const server = createServer(
    (req, res) =>
      void submit(req, res).catch(() => {
        res.writeHead(502)
        res.end()
      }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('模拟端启动失败')
  return {
    sim,
    reply: (text: string) => {
      next = text
    },
    routes: [
      { prefix: '/v1/models/invocations', target: 'http://127.0.0.1:' + address.port },
      { prefix: '/v1/models/', target: sim.url },
      { prefix: '/v1/usage/', target: sim.url },
    ],
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await sim.close()
    },
  }
}

async function forward(req: IncomingMessage, target: string) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers))
    if (
      typeof value === 'string' &&
      !['host', 'connection', 'content-length', 'transfer-encoding'].includes(name)
    )
      headers.set(name, value)
  const body: Buffer[] = []
  for await (const chunk of req) body.push(chunk)
  return fetch(target + req.url, {
    method: req.method ?? 'POST',
    headers,
    ...(body.length ? { body: Buffer.concat(body) } : {}),
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
}
