import { execFile } from 'node:child_process'
import { mkdtemp, readFile, unlink, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { request, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer, type Server } from 'node:https'
import { IntegrationError } from './safety.mts'

async function generateCertificate(dir: string) {
  const certPath = resolve(dir, 'server.crt')
  const keyPath = resolve(dir, 'server.key')
  await promisify(execFile)(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { timeout: 20000 },
  )
  const key = await readFile(keyPath, 'utf8')
  await unlink(keyPath)
  return { certPath, key, cert: await readFile(certPath) }
}

function forward(port: number, req: IncomingMessage, res: ServerResponse) {
  const host = '127.0.0.1'
  const upstream = request(
    {
      host,
      port,
      path: req.url,
      method: req.method,
      headers: {
        ...req.headers,
        host: host + ':' + port,
        'x-forwarded-proto': 'https',
        'x-forwarded-host': host + ':' + req.socket.localPort,
      },
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, response.headers)
      response.on('error', () => res.destroy())
      response.pipe(res)
    },
  )
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  res.once('close', () => upstream.destroy())
  req.pipe(upstream)
}

async function dispose(dir: string, server?: Server) {
  try {
    if (server?.listening) {
      server.closeAllConnections()
      await server[Symbol.asyncDispose]()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 中台只接受 HTTPS 传输授权。代理仅监听回环地址，转发目标不取自请求。
export async function startBrowserProxy(workspace: string, platformUrl: string) {
  const target = new URL(platformUrl)
  if (
    target.origin !== platformUrl ||
    target.protocol !== 'http:' ||
    target.hostname !== '127.0.0.1' ||
    !target.port
  ) {
    throw new IntegrationError('PROXY_TARGET_INVALID', '仅允许转发到本机测试中台')
  }
  const dir = await mkdtemp(resolve(workspace, 'tls-'))
  let server: Server | undefined
  try {
    const { certPath, key, cert } = await generateCertificate(dir)
    server = createServer({ cert, key }, (req, res) => forward(Number(target.port), req, res))
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string')
      throw new IntegrationError('PROXY_START_FAILED', '未获得本机代理端口')
    let closing: Promise<void> | undefined
    return {
      certPath,
      url: 'https://127.0.0.1:' + address.port,
      close: () => (closing ??= dispose(dir, server)),
    }
  } catch (error) {
    await dispose(dir, server)
    throw error
  }
}
