import assert from 'node:assert/strict'
import { test } from 'node:test'
import { proxyDepthVideoToBusinessApi } from '../lib/depth-video-proxy.ts'
import { proxyLibraryToBusinessApi } from '../lib/library-proxy.ts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

const LIBRARY_BASE = '/api/cy/library/ws-1/workbenches/cy/projects/prj-1/library'
const DEPTH_BASE = '/api/depth-video/ws-1/ic/prj-1/job-1'
const FORBIDDEN_HEADER = 'authorization'

function assertNoCorsHeaders(response: Response): void {
  assert.equal(response.headers.get('access-control-allow-origin'), null)
  assert.equal(response.headers.get('access-control-allow-methods'), null)
  assert.equal(response.headers.get('access-control-allow-headers'), null)
}

async function statusAndCode(response: Response): Promise<{ status: number; code?: string }> {
  const body = (await response.json()) as { code?: string }
  return { status: response.status, ...(body.code === undefined ? {} : { code: body.code }) }
}

async function assertLibraryRejections(expectedCalls: () => number): Promise<void> {
  const crossOriginPost = await proxyLibraryToBusinessApi(
    jsonRequest(`${LIBRARY_BASE}/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://attacker.example',
        'Sec-Fetch-Site': 'cross-site',
      },
      body: '{}',
    }),
  )
  assert.deepEqual(await statusAndCode(crossOriginPost), {
    status: 403,
    code: 'LIBRARY_ORIGIN_FORBIDDEN',
  })
  assertNoCorsHeaders(crossOriginPost)
  const crossOriginDelete = await proxyLibraryToBusinessApi(
    jsonRequest(`${LIBRARY_BASE}/items/cae_1`, {
      method: 'DELETE',
      headers: { Origin: 'https://attacker.example', 'Sec-Fetch-Site': 'cross-site' },
    }),
  )
  assert.deepEqual(await statusAndCode(crossOriginDelete), {
    status: 403,
    code: 'LIBRARY_ORIGIN_FORBIDDEN',
  })
  const wrongMethod = await proxyLibraryToBusinessApi(
    jsonRequest(`${LIBRARY_BASE}/items`, { method: 'PUT', body: '{}' }),
  )
  assert.equal(wrongMethod.status, 405)
  assert.equal(wrongMethod.headers.get('allow'), 'GET, POST, DELETE')
  assertNoCorsHeaders(wrongMethod)
  for (const path of [
    '/api/cy/library/ws-1/workbenches/cy/projects/prj-1/library',
    `${LIBRARY_BASE}/%2e%2e/escape`,
    '/api/cy/library/ws-1/workbenches/ic/projects/prj-1/library/items',
    '/api/cy/library/ws-1/workbenches/cy/projects/prj-1/other/items',
  ]) {
    const invalid = await proxyLibraryToBusinessApi(jsonRequest(path, { method: 'GET' }))
    assert.deepEqual(await statusAndCode(invalid), { status: 400, code: 'LIBRARY_INVALID_PATH' })
  }
  assert.equal(expectedCalls(), 0)
}

async function assertDepthRejections(expectedCalls: () => number): Promise<void> {
  const wrongMethod = await proxyDepthVideoToBusinessApi(
    jsonRequest(DEPTH_BASE, { method: 'POST', body: '{}' }),
  )
  assert.deepEqual(await statusAndCode(wrongMethod), {
    status: 405,
    code: 'DEPTH_VIDEO_METHOD_NOT_ALLOWED',
  })
  assertNoCorsHeaders(wrongMethod)
  assert.equal(wrongMethod.headers.get('allow'), 'GET')
  for (const path of [
    '/api/depth-video/ws-1/ic/..',
    '/api/depth-video/ws-1/ic/prj-1/job-1/extra',
    '/api/depth-video/ws-1/ic/prj-1/%2e%2e',
  ]) {
    const invalid = await proxyDepthVideoToBusinessApi(jsonRequest(path))
    assert.deepEqual(await statusAndCode(invalid), {
      status: 400,
      code: 'DEPTH_VIDEO_INVALID_PATH',
    })
  }
  assert.equal(expectedCalls(), 0)
}

test('素材库 BFF 拒绝跨源写入与非法路径，同源请求不向下游暴露跨源头', async () => {
  let calls = 0
  let seen: Observation = { body: '' }
  const upstream = {
    status: 201,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Set-Cookie': 'leaked=1',
    },
    body: JSON.stringify({ status: 'ok', created: 1 }),
  }
  await withUpstream(
    (observation) => {
      calls += 1
      seen = observation
      return upstream
    },
    async () => {
      await assertLibraryRejections(() => calls)
      const allowed = await proxyLibraryToBusinessApi(
        jsonRequest(`${LIBRARY_BASE}/items?category=%E8%A7%86%E9%A2%91`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: 'better-auth.session_token=synthetic',
            Origin: 'http://127.0.0.1',
            'Sec-Fetch-Site': 'same-origin',
            'X-Library-Category': 'video',
            Authorization: 'Bearer synthetic-forbidden',
          },
          body: JSON.stringify({ title: '合成素材' }),
        }),
      )
      assert.equal(allowed.status, 201)
      assert.equal(allowed.headers.get('cache-control'), 'no-store')
      assert.equal(allowed.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(allowed.headers.get('set-cookie'), null)
      assertNoCorsHeaders(allowed)
      assert.deepEqual(await allowed.json(), { status: 'ok', created: 1 })
    },
  )
  assert.equal(calls, 1)
  assert.equal(seen.method, 'POST')
  assert.equal(
    seen.url,
    '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/library/items?category=%E8%A7%86%E9%A2%91',
  )
  assert.equal(seen.cookie, 'better-auth.session_token=synthetic')
  assert.equal(seen.contentType, 'application/json')
  assert.equal(seen.body, JSON.stringify({ title: '合成素材' }))
  assert.ok(!(seen as unknown as Record<string, unknown>)[FORBIDDEN_HEADER])
})

test('深度视频 BFF 只接受严格路径的 GET，并清除上游跨源头', async () => {
  let calls = 0
  let seen: Observation = { body: '' }
  const upstream = {
    status: 404,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Set-Cookie': 'leaked=1',
    },
    body: JSON.stringify({ code: 'DEPTH_JOB_NOT_FOUND', message: '深度任务不存在' }),
  }
  await withUpstream(
    (observation) => {
      calls += 1
      seen = observation
      return upstream
    },
    async () => {
      await assertDepthRejections(() => calls)
      const forwarded = await proxyDepthVideoToBusinessApi(
        jsonRequest(DEPTH_BASE, {
          headers: {
            Cookie: 'better-auth.session_token=synthetic',
            Origin: 'http://127.0.0.1',
            'Sec-Fetch-Site': 'same-origin',
            Authorization: 'Bearer synthetic-forbidden',
          },
        }),
      )
      assert.deepEqual(await statusAndCode(forwarded), {
        status: 404,
        code: 'DEPTH_JOB_NOT_FOUND',
      })
      assert.equal(forwarded.headers.get('cache-control'), 'no-store')
      assert.equal(forwarded.headers.get('set-cookie'), null)
      assertNoCorsHeaders(forwarded)
    },
  )
  assert.equal(calls, 1)
  assert.equal(seen.method, 'GET')
  assert.equal(seen.url, '/v1/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/depth-jobs/job-1/video')
  assert.equal(seen.cookie, 'better-auth.session_token=synthetic')
  assert.ok(!(seen as unknown as Record<string, unknown>)[FORBIDDEN_HEADER])
})
