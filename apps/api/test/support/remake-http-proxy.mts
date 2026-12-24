import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

const FORWARD_SKIP = new Set([
  'host',
  'connection',
  'content-length',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

const RESPONSE_SKIP = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

async function requestBody(request: IncomingMessage): Promise<Buffer | undefined> {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks)
}

function forwardHeaders(request: IncomingMessage): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) {
    if (value === undefined || FORWARD_SKIP.has(name.toLowerCase())) continue
    headers.set(name, Array.isArray(value) ? value.join(', ') : value)
  }
  return headers
}

async function writeUpstreamResponse(upstream: Response, response: ServerResponse): Promise<void> {
  const payload = Buffer.from(await upstream.arrayBuffer())
  const responseHeaders: Record<string, string> = {}
  for (const [name, value] of upstream.headers.entries()) {
    const lower = name.toLowerCase()
    if (RESPONSE_SKIP.has(lower) || lower === 'set-cookie') continue
    responseHeaders[name] = value
  }
  response.writeHead(upstream.status, {
    ...responseHeaders,
    'content-length': String(payload.length),
  })
  response.end(payload)
}

async function forward(
  targetBase: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const headers = forwardHeaders(request)
  const body = await requestBody(request)
  const upstream = await fetch(`${targetBase}${request.url ?? '/'}`, {
    method: request.method ?? 'GET',
    headers,
    ...(body === undefined ? {} : { body: body as unknown as BodyInit }),
    redirect: 'manual',
  })
  await writeUpstreamResponse(upstream, response)
}

export async function startCombinedProxy(
  targetFor: (pathname: string) => string,
): Promise<{ readonly url: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    void forward(targetFor(pathname), request, response).catch(() => {
      if (!response.headersSent) response.writeHead(502, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ code: 'PLATFORM_UNAVAILABLE', message: '组合测试桩转发失败' }))
    })
  })
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('组合测试桩未取得端口')
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    },
  }
}
