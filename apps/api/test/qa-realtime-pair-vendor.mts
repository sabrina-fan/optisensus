import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Duplex } from 'node:stream'
import { gunzipSync, gzipSync } from 'node:zlib'
import type { TestContext } from 'node:test'

// 回环替身只处理本测试使用的带掩码单帧二进制消息。
function frames(socket: Duplex, accept: (packet: Buffer) => void) {
  let pending = Buffer.alloc(0)
  socket.on('data', (chunk: Buffer) => {
    pending = Buffer.concat([pending, chunk])
    while (pending.length >= 2) {
      if (pending[0] === 0x88) {
        socket.end(Buffer.from([0x88, 0]))
        return
      }
      assert.equal(pending[0], 0x82)
      const size = pending[1]!
      assert.ok(size >= 128 && size < 255)
      const offset = size === 254 ? 4 : 2
      if (pending.length < offset + 4) return
      const length = offset === 4 ? pending.readUInt16BE(2) : size - 128
      const end = offset + 4 + length
      if (pending.length < end) return
      const packet = pending.subarray(offset + 4, end)
      for (let i = 0; i < packet.length; i++) packet[i] = packet[i]! ^ pending[offset + (i % 4)]!
      pending = pending.subarray(end)
      accept(packet)
    }
  })
}
function response(sequence: number, text: string, final = false) {
  const payload = gzipSync(
    JSON.stringify({
      result: { text, ...(final && { is_final: true, end_time: 190 }) },
      ...(final && {
        request_id: 'pair-receipt',
        usage: { input_tokens: 12, output_tokens: 34, total_tokens: 46 },
      }),
    }),
  )
  const header = Buffer.alloc(16)
  header.set([0x82, 126])
  header.writeUInt16BE(12 + payload.length, 2)
  header.set([0x11, final ? 0x93 : 0x91, 0x11, 0], 4)
  header.writeInt32BE(sequence, 8)
  header.writeUInt32BE(payload.length, 12)
  const packet = Buffer.concat([header.subarray(4), payload])
  return packet.length < 126
    ? Buffer.concat([Buffer.from([0x82, packet.length]), packet])
    : Buffer.concat([header, payload])
}

function session(socket: Duplex, id: string) {
  const audio: Buffer[] = []
  frames(socket, (packet) => {
    assert.equal(packet.readUInt32BE(8), packet.length - 12)
    const data = gunzipSync(packet.subarray(12))
    if (packet[1]! >> 4 === 1) {
      const config: unknown = JSON.parse(data.toString())
      assert.partialDeepStrictEqual(config, { audio: { format: 'pcm', rate: 16000, channel: 1 } })
    } else if (packet.readInt32BE(4) < 0) {
      const last = response(3, '合成末词。', true)
      socket.write(Buffer.concat([last, last]))
    } else {
      audio.push(data)
      socket.write(response(audio.length, audio.length === 1 ? '合成' : '合成末'))
    }
  })
  return { id, audio }
}

export async function vendor(t: TestContext) {
  const secret = randomBytes(24).toString('hex')
  const sockets = new Set<Duplex>()
  const orders: ReturnType<typeof session>[] = []
  const server = createServer()
  const path = '/api/v3/plan/sauc/bigmodel_async'
  server.on('upgrade', (req, socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    assert.equal(req.url, path)
    assert.ok(req.headers['x-api-key'] === secret)
    assert.equal(req.headers['x-api-resource-id'], 'synthetic-resource-id')
    const id = req.headers['x-api-request-id']
    assert.equal(typeof id, 'string')
    const accept = createHash('sha1')
      .update(String(req.headers['sec-websocket-key']) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64')
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ' +
        accept +
        '\r\n\r\n',
    )
    orders.push(session(socket, String(id)))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    for (const socket of sockets) socket.destroy()
    server.close()
    await once(server, 'close')
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  return { orders, secret, endpoint: 'ws://127.0.0.1:' + addr.port + path }
}
