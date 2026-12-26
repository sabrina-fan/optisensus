import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { TestContext } from 'node:test'

export async function speechEndpoint(
  t: TestContext,
  handle: (req: IncomingMessage, res: ServerResponse, body: string) => void | Promise<void>,
) {
  async function serve(req: IncomingMessage, res: ServerResponse) {
    let body = ''
    for await (const part of req) body += part
    await handle(req, res, body)
  }
  const server = createServer((req, res) => {
    void serve(req, res).catch(() => res.destroy())
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return 'http://127.0.0.1:' + address.port
}
