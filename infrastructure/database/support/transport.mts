import { once } from 'node:events'
import { createConnection, createServer } from 'node:net'

// PostgreSQL SSLRequest has no startup parameters or credentials. The pinned
// test image runs without TLS, so its only expected response is a single N.
const sslRequest = Buffer.from('0000000804d2162f', 'hex')

export function probeTransport(port: number, timeout = 2000): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port })
    const timer = setTimeout(() => finish(new Error('PostgreSQL SSLRequest 超时')), timeout)
    function finish(error?: Error) {
      clearTimeout(timer)
      socket.destroy()
      if (error) reject(error)
      else resolve()
    }
    socket.once('error', finish)
    socket.once('connect', () => socket.write(sslRequest))
    socket.once('end', () =>
      finish(Object.assign(new Error('PostgreSQL SSLRequest EOF'), { code: 'ECONNRESET' })),
    )
    socket.once('data', (reply) => {
      if (reply.length === 1 && reply[0] === 0x4e) finish()
      else finish(new Error('PostgreSQL SSLRequest 响应异常'))
    })
  })
}

// Colima allocates random published ports in the guest, which cannot see
// listeners on the Darwin host. Release the host reservation before Compose.
export async function selectHostPort(excluded?: number): Promise<number> {
  const listener = createServer((socket) => socket.destroy())
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  try {
    const address = listener.address()
    if (!address || typeof address === 'string') throw new Error('测试 PostgreSQL 宿主端口分配失败')
    // Keep an excluded port bound while selecting a distinct replacement.
    if (address.port === excluded) return await selectHostPort()
    return address.port
  } finally {
    await listener[Symbol.asyncDispose]()
  }
}
