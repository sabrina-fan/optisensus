import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { GET } from '../app/api/status/route.ts'

type UpstreamReply = { status: number; contentType?: string; body: string }

async function runRoute(reply: UpstreamReply) {
  const server = createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/ready') {
      response.writeHead(400).end()
      return
    }
    response.writeHead(reply.status, { 'Content-Type': reply.contentType ?? 'application/json' })
    response.end(reply.body)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert(address && typeof address === 'object', '上游未取得端口')
  const previous = process.env.OPTISENSUS_API_BASE_URL
  process.env.OPTISENSUS_API_BASE_URL = `http://127.0.0.1:${address.port}`
  try {
    const response = await GET()
    const body: unknown = await response.json()
    return { status: response.status, body: body as Record<string, unknown> }
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = previous
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('业务 API 就绪时 /api/status 保持 200 和原载荷', async () => {
  const traceId = randomUUID()
  const body = { status: 'ready', workerReady: true, traceId, service: 'optisensus-api' }
  const result = await runRoute({ status: 200, body: JSON.stringify(body) })
  assert.equal(result.status, 200)
  assert.deepEqual(result.body, body)
})

test('业务 API 的 Worker 不可用和平台不可用时保留 503 与载荷', async () => {
  const traceId = randomUUID()
  const worker = {
    status: 'not_ready',
    workerReady: false,
    traceId,
    code: 'WORKER_NOT_READY',
    message: '执行进程未就绪',
    retryable: true,
    service: 'optisensus-api',
  }
  const workerResult = await runRoute({ status: 503, body: JSON.stringify(worker) })
  assert.equal(workerResult.status, 503)
  assert.deepEqual(workerResult.body, worker)

  const platformTrace = randomUUID()
  const platform = {
    status: 'unavailable',
    workerReady: false,
    traceId: platformTrace,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务不可用，请稍后重试',
    retryable: true,
    service: 'optisensus-api',
  }
  const platformResult = await runRoute({ status: 503, body: JSON.stringify(platform) })
  assert.equal(platformResult.status, 503)
  assert.deepEqual(platformResult.body, platform)
})

test('缺少 traceId、对象 message、状态不匹配或非 JSON 均返回 502 安全载荷', async () => {
  const traceId = randomUUID()
  const cases: UpstreamReply[] = [
    {
      status: 200,
      body: JSON.stringify({ status: 'ready', workerReady: true, service: 'optisensus-api' }),
    },
    {
      status: 503,
      body: JSON.stringify({
        status: 'unavailable',
        workerReady: false,
        traceId,
        code: 'PLATFORM_UNAVAILABLE',
        message: { detail: 'object' },
        retryable: true,
        service: 'optisensus-api',
      }),
    },
    {
      status: 200,
      body: JSON.stringify({
        status: 'not_ready',
        workerReady: false,
        traceId,
        code: 'WORKER_NOT_READY',
        message: '执行进程未就绪',
        retryable: true,
        service: 'optisensus-api',
      }),
    },
    { status: 500, contentType: 'text/plain', body: 'Internal Error' },
    {
      status: 500,
      body: JSON.stringify({ status: 'unavailable', workerReady: false, traceId }),
    },
  ]
  for (const reply of cases) {
    const result = await runRoute(reply)
    assert.equal(result.status, 502)
    assert.equal(result.body.status, 'unavailable')
    assert.equal(result.body.workerReady, false)
    assert.equal(result.body.code, 'BUSINESS_API_RESPONSE_INVALID')
    assert.equal(typeof result.body.message, 'string')
    assert.match(String(result.body.traceId), /^[0-9a-f-]{36}$/i)
  }
})
