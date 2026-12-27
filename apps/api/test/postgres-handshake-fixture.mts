import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

export type Scenario = 'ok' | 'first-probe' | 'authentication' | 'query' | 'cluster' | 'role'
const authOk = Buffer.from('520000000800000000', 'hex')
const ready = Buffer.from('5a0000000549', 'hex')

function int32(value: number) {
  const bytes = Buffer.alloc(4)
  bytes.writeInt32BE(value)
  return bytes
}

function message(type: string, ...parts: Buffer[]) {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from(type), int32(body.length + 4), body])
}

function identity(cluster: string, role: string) {
  // Two text fields (OID 25), followed by one row and CommandComplete.
  const text = Buffer.from('00000000000000000019ffffffffffff0000', 'hex')
  const count = Buffer.from([0, 2])
  const fields = message('T', count, Buffer.from('cluster\0'), text, Buffer.from('role\0'), text)
  const row = message(
    'D',
    count,
    int32(cluster.length),
    Buffer.from(cluster),
    int32(role.length),
    Buffer.from(role),
  )
  return Buffer.concat([fields, row, message('C', Buffer.from('SELECT 1\0')), ready])
}

function postgres(project: string, scenario: Scenario, events: string[]) {
  return createServer((socket) => {
    socket.once('data', (packet) => {
      const data = Buffer.from(packet)
      if (data.toString('hex') === '0000000804d2162f') {
        events.push('SSLRequest')
        if (scenario === 'first-probe' && events.length === 1) socket.resetAndDestroy()
        else socket.end('N')
        return
      }
      assert.equal(data.readUInt32BE(0), data.length)
      assert.equal(data.readUInt32BE(4), 196608)
      events.push('StartupMessage')
      if (scenario === 'authentication') {
        socket.end(authOk)
        return
      }
      socket.write(Buffer.concat([authOk, ready]))
      socket.on('data', (request) => {
        const query = Buffer.from(request)
        if (query[0] === 0x58) return
        assert.equal(query[0], 0x51)
        assert.equal(query.readUInt32BE(1), query.length - 1)
        events.push(query.subarray(5, -1).toString())
        if (scenario === 'query') socket.resetAndDestroy()
        else
          socket.write(
            identity(scenario === 'cluster' ? 'other' : project, scenario === 'role' ? 'other' : 'postgres'),
          )
      })
    })
  })
}

// Fake Compose and the test run in separate processes. Bind only after up
// supplies the actual host port, or let the OS allocate one on Linux.
export async function handshakeFixture(t: TestContext, dir: string, scenario: Scenario = 'ok') {
  const path = join(dir, 'pg.sock')
  const events: string[] = []
  const servers = new Map<string, Server>()
  const ports = new Map<string, number>()

  async function handle(socket: Socket, command: string) {
    const [action, project, requested] = command.split('|')
    assert.ok(project && /^optisensus-base002-[0-9a-f]{8}$/u.test(project))
    if (action === 'down') {
      await servers.get(project)?.[Symbol.asyncDispose]()
      servers.delete(project)
      socket.end()
      return
    }
    assert.equal(action, 'up')
    assert.ok(!servers.has(project))
    const port = Number(requested)
    if (process.platform === 'darwin') assert.ok(port > 0)
    const server = postgres(project, scenario, events)
    servers.set(project, server)
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    if (port) assert.equal(address.port, port)
    ports.set(project, address.port)
    socket.end('127.0.0.1:' + address.port)
  }

  const failures: unknown[] = []
  const control = createServer({ allowHalfOpen: true }, (socket) => {
    let command = ''
    socket.on('data', (part) => {
      command += part
    })
    socket.on('end', () => {
      void handle(socket, command).catch((error) => {
        failures.push(error)
        socket.destroy()
      })
    })
  })
  control.listen(path)
  await once(control, 'listening')
  t.after(async () => {
    await control[Symbol.asyncDispose]()
    for (const server of servers.values()) await server[Symbol.asyncDispose]()
    if (failures.length) throw new AggregateError(failures, '模拟 Compose 端口操作失败')
  })
  return { path, ports, events, servers }
}
