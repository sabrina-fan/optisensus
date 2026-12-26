import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http'
import type { ModelHarness } from './mp-005-harness.mts'

function forwardRequest(target: string, req: IncomingMessage, res: ServerResponse) {
  const upstream = request(
    target + req.url,
    {
      headers: req.headers,
      method: req.method,
    },
    (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers)
      reply.pipe(res)
    },
  )
  upstream.on('error', () => res.destroy())
  req.pipe(upstream)
}

// 只拦住第一个匹配的请求，其他 HTTP 请求照常到达本地模拟器。
export async function withWorkflowGate<T>(
  harness: ModelHarness,
  path: string,
  start: () => Promise<T>,
  interleave: (pending: Promise<T>) => Promise<void>,
  timeout = false,
): Promise<T> {
  let held = false
  const server = createServer((req, res) => {
    const forward = () => forwardRequest(harness.simulator.url, req, res)
    if (!held && req.url?.split('?')[0] === path) {
      held = true
      server.once('release', timeout ? () => res.destroy() : forward)
      server.emit('held')
    } else forward()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  try {
    harness.setEnv({
      TC_PLATFORM_REQUEST_TIMEOUT_MS: timeout ? '1500' : undefined,
      TC_PLATFORM_BASE_URL: `http://127.0.0.1:${address.port}`,
    })
    await harness.restart()
    const ready = once(server, 'held', { signal: AbortSignal.timeout(10000) })
    const pending = start()
    try {
      await ready
      await interleave(pending)
    } finally {
      server.emit('release')
      await pending
    }
    return pending
  } finally {
    server.closeAllConnections()
    server.close()
    harness.setEnv({
      TC_PLATFORM_REQUEST_TIMEOUT_MS: undefined,
      TC_PLATFORM_BASE_URL: undefined,
    })
    await harness.restart()
  }
}
