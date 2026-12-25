import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test } from 'node:test'
import {
  checkPlatformReadiness,
  platformRequestTimeoutMs,
  resolveApiConfig,
} from '../src/platform-readiness.ts'
import { startPlatformStub } from '../../../tools/dev/base-001-platform.mts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function serve(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

test('默认监听 127.0.0.1:3001，中台默认 127.0.0.1:4000，环境变量可配置', () => {
  assert.deepEqual(resolveApiConfig({}), {
    host: '127.0.0.1',
    port: 3001,
    platform: { baseUrl: 'http://127.0.0.1:4000', timeoutMs: 3000, requestTimeoutMs: 30000 },
  })
  assert.deepEqual(
    resolveApiConfig({
      OPTISENSUS_API_HOST: '0.0.0.0',
      OPTISENSUS_API_PORT: '3101',
      TC_PLATFORM_BASE_URL: 'http://127.0.0.1:4100/',
      TC_PLATFORM_READY_TIMEOUT_MS: '1200',
      TC_PLATFORM_REQUEST_TIMEOUT_MS: '45000',
    }),
    {
      host: '0.0.0.0',
      port: 3101,
      platform: { baseUrl: 'http://127.0.0.1:4100', timeoutMs: 1200, requestTimeoutMs: 45000 },
    },
  )
  for (const env of [
    { TC_PLATFORM_BASE_URL: 'not-a-url' },
    { TC_PLATFORM_BASE_URL: 'ftp://127.0.0.1:4000' },
    { TC_PLATFORM_BASE_URL: 'http://user:pass@127.0.0.1:4000' },
    { TC_PLATFORM_BASE_URL: 'http://127.0.0.1:4000/?x=1' },
    { TC_PLATFORM_BASE_URL: 'http://127.0.0.1:4000/#frag' },
    { OPTISENSUS_API_PORT: '0' },
    { OPTISENSUS_API_PORT: '' },
    { OPTISENSUS_API_PORT: '1e3' },
    { OPTISENSUS_API_PORT: '3001.0' },
    { TC_PLATFORM_READY_TIMEOUT_MS: 'abc' },
    { TC_PLATFORM_READY_TIMEOUT_MS: '60001' },
    { TC_PLATFORM_REQUEST_TIMEOUT_MS: 'abc' },
    { TC_PLATFORM_REQUEST_TIMEOUT_MS: '99' },
    { TC_PLATFORM_REQUEST_TIMEOUT_MS: '600001' },
  ]) {
    assert.throws(() => resolveApiConfig(env), /配置/)
  }
})

test('就绪超时与业务请求超时分离，直接构造配置沿用 timeoutMs', async () => {
  assert.equal(platformRequestTimeoutMs({ baseUrl: 'http://127.0.0.1:4000', timeoutMs: 3000 }), 3000)
  assert.equal(
    platformRequestTimeoutMs({
      baseUrl: 'http://127.0.0.1:4000',
      timeoutMs: 3000,
      requestTimeoutMs: 30000,
    }),
    30000,
  )
  const hanging = await serve(() => undefined)
  try {
    const started = Date.now()
    const result = await checkPlatformReadiness(
      { baseUrl: hanging.url, timeoutMs: 120, requestTimeoutMs: 30000 },
      randomUUID(),
    )
    assert.equal(result.httpStatus, 503)
    assert.equal(result.body.code, 'PLATFORM_UNAVAILABLE')
    assert.ok(Date.now() - started < 2000)
  } finally {
    await hanging.close()
  }
})

test('中台就绪时把业务生成的 traceId 原值传给中台并关联返回', async (t) => {
  const stub = await startPlatformStub()
  t.after(() => stub.stop())
  const traceId = randomUUID()
  const result = await checkPlatformReadiness({ baseUrl: stub.url, timeoutMs: 2000 }, traceId)
  assert.equal(result.httpStatus, 200)
  assert.deepEqual(result.body, {
    status: 'ready',
    workerReady: true,
    traceId,
    service: 'optisensus-api',
  })
  assert.match(traceId, uuid)
  assert.deepEqual(stub.requests, [{ method: 'GET', path: '/ready', traceId }])
})

test('Worker 不可用返回 503 WORKER_NOT_READY，与网络中断区分', async (t) => {
  const stub = await startPlatformStub({ mode: 'worker-unavailable' })
  t.after(() => stub.stop())
  const traceId = randomUUID()
  const result = await checkPlatformReadiness({ baseUrl: stub.url, timeoutMs: 2000 }, traceId)
  assert.equal(result.httpStatus, 503)
  assert.deepEqual(result.body, {
    status: 'not_ready',
    workerReady: false,
    traceId,
    code: 'WORKER_NOT_READY',
    message: '执行进程未就绪',
    retryable: true,
    service: 'optisensus-api',
  })
  assert.equal(stub.requests.at(-1)?.traceId, traceId)
})

test('中台中断识别为 PLATFORM_UNAVAILABLE，恢复后重试成功', async (t) => {
  const stub = await startPlatformStub()
  t.after(() => stub.stop())
  await stub.stop()
  const failedTrace = randomUUID()
  const failed = await checkPlatformReadiness({ baseUrl: stub.url, timeoutMs: 2000 }, failedTrace)
  assert.equal(failed.httpStatus, 503)
  assert.deepEqual(failed.body, {
    status: 'unavailable',
    workerReady: false,
    traceId: failedTrace,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务不可用，请稍后重试',
    retryable: true,
    service: 'optisensus-api',
  })
  assert.equal(stub.requests.length, 0)

  await stub.start()
  const recoveredTrace = randomUUID()
  const recovered = await checkPlatformReadiness({ baseUrl: stub.url, timeoutMs: 2000 }, recoveredTrace)
  assert.equal(recovered.httpStatus, 200)
  assert.deepEqual(recovered.body, {
    status: 'ready',
    workerReady: true,
    traceId: recoveredTrace,
    service: 'optisensus-api',
  })
  assert.equal(stub.requests.at(-1)?.traceId, recoveredTrace)
})

test('中台回传不同 traceId 或异常响应时拒绝声称就绪', async (t) => {
  const stub = await startPlatformStub({ mode: 'invalid-trace' })
  t.after(() => stub.stop())
  const invalidTrace = randomUUID()
  const invalid = await checkPlatformReadiness({ baseUrl: stub.url, timeoutMs: 2000 }, invalidTrace)
  assert.equal(invalid.httpStatus, 502)
  assert.deepEqual(invalid.body, {
    status: 'unavailable',
    workerReady: false,
    traceId: invalidTrace,
    code: 'PLATFORM_RESPONSE_INVALID',
    message: '中台响应异常，请稍后重试',
    retryable: true,
    service: 'optisensus-api',
  })

  stub.setMode('unexpected')
  const unexpectedTrace = randomUUID()
  const unexpected = await checkPlatformReadiness({ baseUrl: stub.url, timeoutMs: 2000 }, unexpectedTrace)
  assert.equal(unexpected.httpStatus, 502)
  assert.equal(unexpected.body.code, 'PLATFORM_RESPONSE_INVALID')
  assert.equal(unexpected.body.traceId, unexpectedTrace)
  assert.equal(unexpected.upstream?.httpStatus, 500)
})

test('超时中止挂起的中台请求并返回平台不可用', async () => {
  const server = await serve(() => undefined)
  try {
    const started = Date.now()
    const result = await checkPlatformReadiness({ baseUrl: server.url, timeoutMs: 120 }, randomUUID())
    assert.equal(result.httpStatus, 503)
    assert.equal(result.body.code, 'PLATFORM_UNAVAILABLE')
    assert.ok(Date.now() - started < 2000)
  } finally {
    await server.close()
  }
})

test('非 JSON 200 与畸形 503 返回 PLATFORM_RESPONSE_INVALID 并留存上游诊断', async () => {
  const nonJson = await serve((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/plain' })
    response.end('not json')
  })
  try {
    const result = await checkPlatformReadiness({ baseUrl: nonJson.url, timeoutMs: 1000 }, randomUUID())
    assert.equal(result.httpStatus, 502)
    assert.equal(result.body.code, 'PLATFORM_RESPONSE_INVALID')
    assert.equal(result.upstream?.httpStatus, 200)
  } finally {
    await nonJson.close()
  }
  const traceId = randomUUID()
  const malformed = await serve((_request, response) => {
    response.writeHead(503, { 'Content-Type': 'application/json' })
    response.end(
      JSON.stringify({
        status: 'not_ready',
        workerReady: false,
        traceId,
        code: 'WORKER_NOT_READY',
        message: '执行进程未就绪',
        retryable: false,
      }),
    )
  })
  try {
    const result = await checkPlatformReadiness({ baseUrl: malformed.url, timeoutMs: 1000 }, traceId)
    assert.equal(result.httpStatus, 502)
    assert.equal(result.body.code, 'PLATFORM_RESPONSE_INVALID')
    assert.equal(result.upstream?.httpStatus, 503)
    assert.equal(result.upstream?.code, 'WORKER_NOT_READY')
  } finally {
    await malformed.close()
  }
})

test('拒绝中台重定向且不访问目标地址', async () => {
  let followed = 0
  const target = await serve((_request, response) => {
    followed += 1
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end('{}')
  })
  const redirect = await serve((_request, response) => {
    response.writeHead(302, { Location: `${target.url}/other` })
    response.end()
  })
  try {
    const result = await checkPlatformReadiness({ baseUrl: redirect.url, timeoutMs: 1000 }, randomUUID())
    assert.equal(result.httpStatus, 503)
    assert.equal(result.body.code, 'PLATFORM_UNAVAILABLE')
    assert.equal(followed, 0)
  } finally {
    await redirect.close()
    await target.close()
  }
})

test('合成中台拒绝缺失或非 UUID 的 X-Trace-Id', async (t) => {
  const stub = await startPlatformStub()
  t.after(() => stub.stop())
  for (const headers of [{}, { 'X-Trace-Id': 'not-a-uuid' }]) {
    const response = await fetch(`${stub.url}/ready`, { headers })
    assert.equal(response.status, 400)
    const body = (await response.json()) as { code?: string }
    assert.equal(body.code, 'INVALID_TRACE_ID')
  }
})
