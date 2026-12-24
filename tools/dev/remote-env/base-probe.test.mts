import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { test } from 'vitest'
import { probePlatformBase, SYNTHETIC_TRACE_ID } from './base-probe.mts'
import type { BaseProbe } from './types.mts'

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('测试服务未监听 TCP 端口')
  return `http://127.0.0.1:${address.port}`
}

function syntheticServer(): Server {
  return createServer((request, response) => {
    const send = (status: number, body: Record<string, unknown>): void => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    if (request.url === '/health') return send(200, { status: 'ok' })
    if (request.url === '/version') {
      return send(200, {
        service: 'platform-api',
        version: '0.1.0',
        commit: 'synthetic-commit',
        secretField: 'synthetic-secret-value',
      })
    }
    if (request.url === '/ready') {
      return send(200, { status: 'ready', workerReady: true, traceId: request.headers['x-trace-id'] })
    }
    if (request.url === '/v1/identity/probe') {
      return send(401, { code: 'SERVICE_UNAUTHORIZED', message: '拒绝匿名' })
    }
    return send(404, { code: 'NOT_FOUND' })
  })
}

function assertHealthyProbe(probe: BaseProbe): void {
  assert.equal(probe.attempted, true)
  assert.ok(probe.health)
  assert.ok(probe.version)
  assert.ok(probe.ready)
  assert.ok(probe.identityProbe)
  assert.equal(probe.health.status, 200)
  assert.equal(probe.health.body?.status, 'ok')
  assert.equal(probe.version.body?.service, 'platform-api')
  assert.equal('secretField' in (probe.version.body ?? {}), false)
  assert.equal(probe.ready.body?.traceId, SYNTHETIC_TRACE_ID)
  assert.equal(probe.identityProbe.status, 401)
  assert.equal(probe.identityProbe.body?.code, 'SERVICE_UNAUTHORIZED')
  assert.equal(probe.baseUrlHost, '127.0.0.1')
}

test('只读探测四个平台入口并过滤未知响应字段', async () => {
  const server = syntheticServer()
  try {
    const baseUrl = await listen(server)
    assertHealthyProbe(await probePlatformBase(baseUrl))
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('无基地址或非法基地址时不发起探测', async () => {
  assert.equal((await probePlatformBase(null)).attempted, false)
  assert.equal((await probePlatformBase('not a url')).attempted, false)
})
