import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GET as workbenchGet, POST as workbenchPost } from '../app/api/workbench/[...path]/route.ts'
import { proxyToBusinessApi } from '../lib/identity-proxy.ts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

const DELIVERY_PATH = '/api/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/deliveries'

async function statusAndCode(response: Response): Promise<{ status: number; code?: string }> {
  const body = (await response.json()) as { code?: string }
  return { status: response.status, ...(body.code === undefined ? {} : { code: body.code }) }
}

function workbenchPostRequest(path: string, init: RequestInit): Promise<Response> {
  return workbenchPost(jsonRequest(path, { ...init, method: 'POST' }))
}

test('工作台 BFF 转发交付 POST 载荷并保留安全响应头', async () => {
  let seen: Observation = { body: '' }
  let called = false
  await withUpstream(
    (observation) => {
      called = true
      seen = observation
      return { status: 201, body: JSON.stringify({ status: 'ok', archive: { id: 'arc-test' } }) }
    },
    async () => {
      const payload = JSON.stringify({
        archiveDate: '2026-12-24',
        items: [{ contentBase64: 'eA==', pad: 'x'.repeat(200 * 1024) }],
      })
      const response = await workbenchPostRequest(DELIVERY_PATH, {
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'better-auth.session_token=signed.session',
          Origin: 'http://127.0.0.1',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: payload,
      })
      assert.equal(response.status, 201)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.deepEqual(await response.json(), { status: 'ok', archive: { id: 'arc-test' } })
    },
  )
  assert.equal(called, true)
  assert.equal(seen.method, 'POST')
  assert.equal(seen.url, '/v1/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/deliveries')
  assert.equal(seen.cookie, 'better-auth.session_token=signed.session')
  assert.equal(seen.contentType, 'application/json')
  assert.equal(seen.origin, 'http://127.0.0.1')
  assert.ok(seen.body.length > 200 * 1024)
})

test('工作台 BFF 拒绝跨站、非法路径、错误方法与超限交付请求', async () => {
  let called = false
  await withUpstream(
    () => {
      called = true
      return { status: 200, body: '{}' }
    },
    async () => {
      const crossSite = await workbenchPostRequest(DELIVERY_PATH, {
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://attacker.example',
          'Sec-Fetch-Site': 'cross-site',
        },
        body: '{}',
      })
      assert.deepEqual(await statusAndCode(crossSite), {
        status: 403,
        code: 'WORKBENCH_ORIGIN_FORBIDDEN',
      })
      const traversal = await workbenchPostRequest(
        DELIVERY_PATH.replace('deliveries', 'deliveries%2F..%2Fadmin'),
        {
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        },
      )
      assert.deepEqual(await statusAndCode(traversal), { status: 400, code: 'WORKBENCH_INVALID_PATH' })
      const wrongMethod = await proxyToBusinessApi(
        new Request('http://127.0.0.1/api/workbench/workspaces/ws-1', { method: 'DELETE' }),
        'workbench',
      )
      assert.equal(wrongMethod.status, 405)
      assert.equal(wrongMethod.headers.get('allow'), 'GET, POST, PUT, PATCH')
      const oversized = await workbenchPostRequest(DELIVERY_PATH, {
        headers: { 'Content-Type': 'application/json' },
        body: 'x'.repeat(1024 * 1024 + 1),
      })
      assert.deepEqual(await statusAndCode(oversized), {
        status: 413,
        code: 'WORKBENCH_PAYLOAD_TOO_LARGE',
      })
    },
  )
  assert.equal(called, false)
})

test('工作台 BFF 拒绝超限上游响应体', async () => {
  await withUpstream(
    () => ({
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ok', payload: 'y'.repeat(300 * 1024) }),
    }),
    async () => {
      const response = await workbenchGet(
        jsonRequest('/api/workbench/workspaces/ws-1/deliveries', {
          headers: { Cookie: 'better-auth.session_token=signed.session' },
        }),
      )
      assert.deepEqual(await statusAndCode(response), {
        status: 502,
        code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID',
      })
    },
  )
})
