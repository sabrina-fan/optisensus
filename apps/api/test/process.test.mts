import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startPlatformStub } from '../../../tools/dev/base-001-platform.mts'
import type { PlatformStub } from '../../../tools/dev/base-001-platform.mts'
import { type RunningProcess, startOnFreePort } from '../../../tools/dev/services-harness.mts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const apiDir = resolve(root, 'apps/api')
const entry = resolve(apiDir, 'dist/main.js')
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function getJson(url: string) {
  const response = await fetch(url)
  const body: unknown = await response.json()
  return { status: response.status, body, cacheControl: response.headers.get('cache-control') }
}

function logLine(running: RunningProcess, traceId: string) {
  return running
    .output()
    .split('\n')
    .find((entry) => entry.includes(traceId))
}

async function startApi(stub: PlatformStub) {
  const started = await startOnFreePort({
    args: [entry],
    cwd: root,
    env: (port) => ({
      ...process.env,
      OPTISENSUS_BUDGET_UNCONFIGURED_MODE: 'allow',
      NODE_ENV: 'production',
      OPTISENSUS_API_HOST: '127.0.0.1',
      OPTISENSUS_API_PORT: String(port),
      TC_PLATFORM_BASE_URL: stub.url,
      TC_PLATFORM_READY_TIMEOUT_MS: '1500',
    }),
    health: (port) => `http://127.0.0.1:${port}/health`,
    label: '业务 API',
  })
  return { ...started, base: `http://127.0.0.1:${started.port}` }
}

async function stopped(child: import('node:child_process').ChildProcess) {
  const exited = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
  try {
    return await exited
  } finally {
    clearTimeout(timer)
  }
}

async function assertHealth(base: string) {
  const health = await getJson(`${base}/health`)
  assert.equal(health.status, 200)
  assert.equal(health.cacheControl, 'no-store')
  assert.equal((health.body as { status?: string }).status, 'ok')
  assert.equal((health.body as { service?: string }).service, 'optisensus-api')
  assert.equal(typeof (health.body as { release?: unknown }).release, 'string')
}

async function readyBody(base: string, stub: PlatformStub) {
  const ready = await getJson(`${base}/ready`)
  assert.equal(ready.status, 200)
  assert.equal(ready.cacheControl, 'no-store')
  const body = ready.body as {
    status: string
    workerReady: boolean
    traceId: string
    service: string
  }
  assert.deepEqual(body, {
    status: 'ready',
    workerReady: true,
    traceId: body.traceId,
    service: 'optisensus-api',
  })
  assert.match(body.traceId, uuid)
  assert.equal(stub.requests.at(-1)?.traceId, body.traceId)
  return body
}

async function assertReady(base: string, stub: PlatformStub, running: RunningProcess) {
  const body = await readyBody(base, stub)
  assert.equal(stub.requests.at(-1)?.path, '/ready')
  assert.ok(logLine(running, body.traceId)?.includes('"status":"ready"'), '业务日志应含同一 traceId')
  return body.traceId
}

async function assertWorker(base: string, stub: PlatformStub, running: RunningProcess, previous: string) {
  const worker = await getJson(`${base}/ready`)
  assert.equal(worker.status, 503)
  assert.equal(worker.cacheControl, 'no-store')
  const body = worker.body as { traceId: string }
  assert.deepEqual(body, {
    status: 'not_ready',
    workerReady: false,
    traceId: body.traceId,
    code: 'WORKER_NOT_READY',
    message: '执行进程未就绪',
    retryable: true,
    service: 'optisensus-api',
  })
  assert.match(body.traceId, uuid)
  assert.notEqual(body.traceId, previous)
  assert.equal(stub.requests.at(-1)?.traceId, body.traceId)
  assert.ok(logLine(running, body.traceId)?.includes('"code":"WORKER_NOT_READY"'))
  return body.traceId
}

async function assertInvalid(base: string, stub: PlatformStub, running: RunningProcess, previous: string) {
  const invalid = await getJson(`${base}/ready`)
  assert.equal(invalid.status, 502)
  assert.equal(invalid.cacheControl, 'no-store')
  const body = invalid.body as { traceId: string; code?: string }
  assert.equal(body.code, 'PLATFORM_RESPONSE_INVALID')
  assert.match(body.traceId, uuid)
  assert.notEqual(body.traceId, previous)
  assert.equal(stub.requests.at(-1)?.traceId, body.traceId)
  const line = logLine(running, body.traceId)
  assert.ok(line?.includes('"upstreamHttpStatus":500'), '业务日志应记录上游状态码')
  assert.ok(line?.includes('"upstreamCode":"UNEXPECTED"'), '业务日志应记录上游错误码')
  return body.traceId
}

async function assertOutage(base: string, stub: PlatformStub, running: RunningProcess, before: number) {
  const outage = await getJson(`${base}/ready`)
  assert.equal(outage.status, 503)
  assert.equal(outage.cacheControl, 'no-store')
  const body = outage.body as { traceId: string }
  assert.deepEqual(body, {
    status: 'unavailable',
    workerReady: false,
    traceId: body.traceId,
    code: 'PLATFORM_UNAVAILABLE',
    message: '中台服务不可用，请稍后重试',
    retryable: true,
    service: 'optisensus-api',
  })
  assert.match(body.traceId, uuid)
  assert.equal(stub.requests.length, before)
  assert.ok(logLine(running, body.traceId)?.includes('"code":"PLATFORM_UNAVAILABLE"'))
  return body.traceId
}

test('独立生产进程提供健康与就绪探针，识别中断、Worker 不可用并可在恢复后重试', async (t) => {
  const stub = await startPlatformStub()
  let running: RunningProcess | undefined
  t.after(async () => {
    await running?.stop().catch(() => undefined)
    await stub.stop()
  })
  const started = await startApi(stub)
  running = started.running
  const base = started.base

  await assertHealth(base)
  const readyTrace = await assertReady(base, stub, running)
  stub.setMode('worker-unavailable')
  const workerTrace = await assertWorker(base, stub, running, readyTrace)
  stub.setMode('unexpected')
  await assertInvalid(base, stub, running, workerTrace)

  const beforeOutage = stub.requests.length
  await stub.stop()
  await assertOutage(base, stub, running, beforeOutage)

  stub.setMode('ready')
  await stub.start()
  const recoveredTrace = await assertReady(base, stub, running)
  assert.notEqual(recoveredTrace, workerTrace)

  const [code, signal] = await stopped(running.child)
  assert.equal(code, 0)
  assert.equal(signal, null)
  assert.ok(!running.output().includes('ECONNREFUSED'), '中断日志不应泄露底层错误文本')
})
