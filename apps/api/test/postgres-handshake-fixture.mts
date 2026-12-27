import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import type { TestContext } from 'node:test'
const authenticated = Buffer.from('5200000008000000005a0000000549', 'hex')
const readyRow = Buffer.from(
  '540000001e0001726561647900000000000000000000170004ffffffff0000' +
    '440000000b00010000000131' +
    '430000000d53454c4543542031005a0000000549',
  'hex',
)

export async function handshakePort(
  t: TestContext,
  queries: string[] = [],
  dropFirst: false | 'end' | 'reset' = false,
): Promise<number> {
  const server = createServer((socket) => {
    socket.once('data', () => {
      socket.write(authenticated)
      socket.once('data', (request) => {
        if (!Buffer.isBuffer(request) || request[0] !== 0x51) return
        queries.push(request.subarray(5, -1).toString('utf8'))
        if (dropFirst && queries.length === 1) {
          if (dropFirst === 'reset') socket.resetAndDestroy()
          else socket.end()
        } else socket.write(readyRow)
      })
    })
  })
  await new Promise<void>((ready, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', ready)
  })
  t.after(() => {
    server.close()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return address.port
}
