import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)

export type QaLoadGatewayRoute = {
  readonly prefix: string
  readonly target: string
}

export type QaLoadGateway = {
  readonly url: string
  readonly caPath: string
  close(): Promise<void>
}

const HOP_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'host',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

type TlsPaths = {
  dir: string
  caKey: string
  caCert: string
  serverKey: string
  serverCsr: string
  serverCert: string
  ext: string
}
type OpensslRun = (args: string[]) => Promise<unknown>

function tlsPathsOf(dir: string): TlsPaths {
  return {
    dir,
    caKey: resolve(dir, 'ca.key'),
    caCert: resolve(dir, 'ca.crt'),
    serverKey: resolve(dir, 'server.key'),
    serverCsr: resolve(dir, 'server.csr'),
    serverCert: resolve(dir, 'server.crt'),
    ext: resolve(dir, 'server.ext'),
  }
}

async function createCa(run: OpensslRun, paths: TlsPaths): Promise<void> {
  await run([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-days',
    '2',
    '-nodes',
    '-keyout',
    paths.caKey,
    '-out',
    paths.caCert,
    '-subj',
    '/CN=qa-load-local-ca',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign,cRLSign',
  ])
  await run([
    'req',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-nodes',
    '-keyout',
    paths.serverKey,
    '-out',
    paths.serverCsr,
    '-subj',
    '/CN=127.0.0.1',
  ])
}

async function createServerCert(run: OpensslRun, paths: TlsPaths): Promise<void> {
  await writeFile(
    paths.ext,
    [
      'basicConstraints=CA:FALSE',
      'keyUsage=digitalSignature,keyEncipherment',
      'extendedKeyUsage=serverAuth',
      'subjectAltName=IP:127.0.0.1',
      '',
    ].join('\n'),
  )
  await run([
    'x509',
    '-req',
    '-in',
    paths.serverCsr,
    '-CA',
    paths.caCert,
    '-CAkey',
    paths.caKey,
    '-CAserial',
    paths.caCert + '.srl',
    '-CAcreateserial',
    '-out',
    paths.serverCert,
    '-days',
    '2',
    '-sha256',
    '-extfile',
    paths.ext,
  ])
}

async function generateTlsMaterial(dir: string): Promise<{ key: Buffer; cert: Buffer; caPath: string }> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const paths = tlsPathsOf(dir)
  const openssl = process.env.QA_LOAD_OPENSSL ?? 'openssl'
  const run: OpensslRun = (args) => execute(openssl, args, { timeout: 30000 })
  await createCa(run, paths)
  await createServerCert(run, paths)
  return {
    key: await readFile(paths.serverKey),
    cert: await readFile(paths.serverCert),
    caPath: paths.caCert,
  }
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined
  return Array.isArray(value) ? value.join(', ') : value
}

function forwardHeaders(request: IncomingMessage, injectProxy: boolean, gatewayHost: string): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    const text = headerValue(value)
    if (text === undefined || HOP_HEADERS.has(name.toLowerCase())) continue
    headers.set(name, text)
  }
  if (injectProxy) {
    headers.set('x-forwarded-proto', 'https')
    headers.set('x-forwarded-host', gatewayHost)
  }
  return headers
}

async function requestBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string))
  }
  return Buffer.concat(chunks)
}

function responseHeaders(upstream: Response, payloadLength: number): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [name, value] of upstream.headers.entries()) {
    if (!HOP_HEADERS.has(name.toLowerCase())) headers[name] = value
  }
  headers['content-length'] = String(payloadLength)
  return headers
}

async function forward(
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
  injectProxy: boolean,
  gatewayHost: string,
): Promise<void> {
  const path = request.url ?? '/'
  const body = await requestBody(request)
  const upstream = await fetch(`${targetBase}${path}`, {
    method: request.method ?? 'GET',
    headers: forwardHeaders(request, injectProxy, gatewayHost),
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  const payload = Buffer.from(await upstream.arrayBuffer())
  response.writeHead(upstream.status, responseHeaders(upstream, payload.length))
  response.end(payload)
}

function listen(server: Server): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      assert.ok(address && typeof address === 'object')
      resolvePromise(`https://127.0.0.1:${address.port}`)
    })
  })
}

function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  return new Promise((resolvePromise) => server.close(() => resolvePromise()))
}

export async function startQaLoadGateway(options: {
  routes: readonly QaLoadGatewayRoute[]
  fallback: string
  tlsDir: string
}): Promise<QaLoadGateway> {
  const tls = await generateTlsMaterial(options.tlsDir)
  const server = createServer({ key: tls.key, cert: tls.cert }, (request, response) => {
    const pathname = new URL(request.url ?? '/', 'https://127.0.0.1').pathname
    const route = options.routes.find((entry) => pathname.startsWith(entry.prefix))
    const target = route?.target ?? options.fallback
    const injectProxy = route === undefined
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 443
    const gatewayHost = `127.0.0.1:${port}`
    void forward(target, request, response, injectProxy, gatewayHost).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: '组合测试中台转发失败' }))
    })
  })
  const url = await listen(server)
  return { url, caPath: tls.caPath, close: () => closeServer(server) }
}
