import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type LocalTlsGrantProxy = {
  readonly proxyUrl: string
  readonly tlsUrl: string
  readonly caCertPath: string
  readonly fetchGrant: (url: string) => Promise<Buffer>
  readonly close: () => Promise<void>
}

async function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  return Buffer.concat(chunks)
}

function forwardHeaders(req: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || ['host', 'connection', 'content-length'].includes(k.toLowerCase())) continue
    headers.set(k, Array.isArray(v) ? v.join(', ') : v)
  }
  return headers
}

const SKIP_RESP = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'transfer-encoding',
])

function rewriteTransferGrant(payload: Buffer, tlsUrl: string): Buffer {
  try {
    const parsed = JSON.parse(payload.toString('utf8')) as { grant?: { purpose?: string; url?: string } }
    if (parsed.grant?.purpose === 'transfer' && typeof parsed.grant.url === 'string') {
      const original = new URL(parsed.grant.url)
      const tls = new URL(tlsUrl)
      original.protocol = 'https:'
      original.hostname = tls.hostname
      original.port = tls.port
      parsed.grant.url = original.toString()
      return Buffer.from(JSON.stringify(parsed), 'utf8')
    }
  } catch {
    // 非 JSON 响应原样透传
  }
  return payload
}

function maybeRewriteGrant(
  payload: Buffer,
  url: string | undefined,
  status: number,
  tlsUrl?: string,
): Buffer {
  if (!tlsUrl || status !== 201 || !(url ?? '').includes('/read-grants')) return payload
  return rewriteTransferGrant(payload, tlsUrl)
}

async function pipeUpstream(
  targetBase: string,
  req: IncomingMessage,
  res: ServerResponse,
  tlsUrl?: string,
): Promise<void> {
  const body = await readBody(req)
  const upstream = await fetch(`${targetBase}${req.url ?? '/'}`, {
    method: req.method ?? 'GET',
    headers: forwardHeaders(req),
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  const raw: Buffer = Buffer.from(await upstream.arrayBuffer())
  const payload = maybeRewriteGrant(raw, req.url, upstream.status, tlsUrl)
  const headers: Record<string, string> = {}
  for (const [k, v] of upstream.headers.entries()) {
    if (!SKIP_RESP.has(k.toLowerCase()) && k.toLowerCase() !== 'set-cookie') headers[k] = v
  }
  res.writeHead(upstream.status, { ...headers, 'content-length': String(payload.length) })
  res.end(payload)
}

function generateLocalCert(dir: string): { keyPath: string; certPath: string } {
  const keyPath = join(dir, 'localhost.key')
  const certPath = join(dir, 'localhost.crt')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-days',
      '1',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { stdio: 'ignore', timeout: 15_000 },
  )
  return { keyPath, certPath }
}

function fetchHttpsWithCa(url: string, ca: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { ca }, (res) => {
      if ((res.statusCode ?? 500) >= 400) {
        reject(new Error(`读取授权下载失败 HTTP ${res.statusCode}`))
        res.resume()
        return
      }
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => resolve(Buffer.concat(chunks)))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end()
  })
}

export async function startLocalTlsGrantProxy(
  targetFor: (pathname: string) => string,
  assetsTarget: string,
): Promise<LocalTlsGrantProxy> {
  const certDir = mkdtempSync(join(tmpdir(), 'optisensus-tls-'))
  const { keyPath, certPath } = generateLocalCert(certDir)
  const key = readFileSync(keyPath)
  const cert = readFileSync(certPath)
  const tlsServer = createHttpsServer({ key, cert }, (req, res) => {
    void pipeUpstream(assetsTarget, req, res).catch(() => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
  })
  await new Promise<void>((resolve, reject) => {
    tlsServer.once('error', reject)
    tlsServer.listen(0, '127.0.0.1', () => resolve())
  })
  const tlsAddr = tlsServer.address()
  if (!tlsAddr || typeof tlsAddr !== 'object') throw new Error('TLS 代理未取得端口')
  const tlsUrl = `https://127.0.0.1:${tlsAddr.port}`

  const proxyServer = createHttpServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    void pipeUpstream(targetFor(pathname), req, res, tlsUrl).catch(() => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: '代理转发失败' }))
    })
  })
  await new Promise<void>((resolve, reject) => {
    proxyServer.once('error', reject)
    proxyServer.listen(0, '127.0.0.1', () => resolve())
  })
  const proxyAddr = proxyServer.address()
  if (!proxyAddr || typeof proxyAddr !== 'object') throw new Error('HTTP 代理未取得端口')
  return {
    proxyUrl: `http://127.0.0.1:${proxyAddr.port}`,
    tlsUrl,
    caCertPath: certPath,
    fetchGrant: async (url) => {
      if (url.startsWith('https://')) return fetchHttpsWithCa(url, cert)
      const res = await fetch(url)
      if (!res.ok) throw new Error(`读取授权下载失败 HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    },
    close: async () => {
      proxyServer.closeAllConnections()
      tlsServer.closeAllConnections()
      await Promise.all([
        new Promise<void>((resolve) => proxyServer.close(() => resolve())),
        new Promise<void>((resolve) => tlsServer.close(() => resolve())),
      ])
      rmSync(certDir, { recursive: true, force: true })
    },
  }
}
