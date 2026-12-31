import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { POST as auth } from '../app/api/auth/[...path]/route.ts'
import { POST as frame } from '../app/api/cy/frame-jobs/[...path]/route.ts'
import { POST as library } from '../app/api/cy/library/[...path]/route.ts'
import { POST as canvas } from '../app/api/ic/canvas/[...path]/route.ts'
import { FRAME_JOBS_BASE_PATH } from './support/frame-jobs-route-shared.mts'
import { jsonRequest } from './support/route-upstream.mts'

async function errorCode(response: Response) {
  const value: unknown = await response.json()
  assert(value && typeof value === 'object' && 'code' in value)
  return value.code
}

const routes = [
  [auth, '/api/auth/sign-in/email', 'AUTH'],
  [frame, FRAME_JOBS_BASE_PATH, 'FRAME_JOB'],
  [library, '/api/cy/library/ws/workbenches/cy/projects/p/library/selection/compare', 'LIBRARY'],
  [canvas, '/api/ic/canvas/ws_1/canvases/archive/import', 'CANVAS_ARCHIVE'],
] as const

for (const [post, path, domain] of routes) {
  test(domain + ' 来源、声明超限、已取消均零转发', async (t) => {
    const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
    const send = (headers: Record<string, string>, signal = new AbortController().signal) =>
      post(jsonRequest(path, { method: 'POST', body: '{}', headers, signal }))
    const cross = await send({ 'Sec-Fetch-Site': 'cross-site' })
    assert.equal(cross.status, 403)
    assert.equal(await errorCode(cross), domain + '_ORIGIN_FORBIDDEN')
    const large = await send({ 'Content-Length': '2147483648' })
    assert.equal(large.status, 413)
    assert.equal(await errorCode(large), domain + '_PAYLOAD_TOO_LARGE')
    const aborted = await send({}, AbortSignal.abort())
    assert.equal(aborted.status, domain === 'FRAME_JOB' ? 499 : 503)
    assert.equal(upstream.mock.callCount(), 0)
  })

  test(domain + ' 保留冲突，超时与上游异常不重试且日志脱敏', async (t) => {
    const logs: unknown[][] = []
    t.mock.method(console, 'warn', (...args: unknown[]) => logs.push(args))
    const secret = 'synthetic-private'
    const send = () =>
      post(
        jsonRequest(path + '?key=' + secret, {
          method: 'POST',
          headers: { Cookie: 'better-auth.session_token=' + secret },
          body: secret,
        }),
      )
    const conflict = { code: 'VERSION_CONFLICT', version: 8 }
    const timeout = new AbortController()
    t.mock.method(AbortSignal, 'timeout', () => timeout.signal)
    const upstream = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
      assert.equal(init.redirect, 'error')
      assert.equal(init.cache, 'no-store')
      if (upstream.mock.callCount() === 0) return Response.json(conflict, { status: 409 })
      if (upstream.mock.callCount() === 1) return new Response(secret, { status: 500 })
      timeout.abort(new Error(secret))
      init.signal?.throwIfAborted()
      return Response.json({})
    })
    const first = await send()
    assert.equal(first.status, 409)
    assert.deepEqual(await first.json(), conflict)
    for (let i = 0; i < 2; i++) {
      const failed = await send()
      assert.equal(failed.status, 503)
      assert.equal(await errorCode(failed), domain + '_UPSTREAM_UNAVAILABLE')
    }
    assert.equal(upstream.mock.callCount(), 3)
    assert.equal(logs.length, 2)
    assert.deepEqual(logs, [
      ['bff', { domain, reason: 'upstream', status: 500 }],
      ['bff', { domain, reason: 'timeout' }],
    ])
    assert.doesNotMatch(JSON.stringify(logs), /synthetic-private/)
  })
}

test('工作台媒体仅转发安全会话，缺失、非法、跨站、无效 Range 零转发', async (t) => {
  const next = createRequire(import.meta.url)('next/headers.js') as typeof import('next/headers.js')
  let token = ''
  t.mock.method(next, 'cookies', async () => ({
    get: (name: string) => (name === '__Secure-better-auth.session_token' ? { value: token } : undefined),
  }))
  const { GET } = await import('../app/api/workbench/[...path]/route.ts')
  const root = '/api/workbench/workspaces/ws_12345678-1234-1234-1234-123456789012/workbenches/'
  const model = root + 'ic/bundles/bnd_12345678-1234-1234-1234-123456789012/media/model'
  const page = root + 'cy/books/1234567890abcdef/pages/1/image'
  const seen: Headers[] = []
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    seen.push(new Headers(init.headers))
    return new Response('abc', {
      status: 206,
      headers: { 'Content-Type': 'model/gltf-binary', 'Content-Length': '3', 'Content-Range': 'bytes 1-3/5' },
    })
  })
  for (const path of [model, page]) {
    token = ''
    assert.equal((await GET(jsonRequest(path))).status, 401)
    token = 'private; other=ignored'
    assert.equal((await GET(jsonRequest(path))).status, 401)
    token = 'synthetic'
    assert.equal((await GET(jsonRequest(path, { headers: { 'Sec-Fetch-Site': 'cross-site' } }))).status, 403)
  }
  assert.equal((await GET(jsonRequest(model, { headers: { Range: 'bytes=-' } }))).status, 416)
  assert.equal(seen.length, 0)
  const res = await GET(jsonRequest(model, { headers: { Range: 'bytes=1-3', Cookie: 'other=private' } }))
  assert.equal(res.status, 206)
  assert.equal(res.headers.get('content-range'), 'bytes 1-3/5')
  assert.equal(await res.text(), 'abc')
  assert.equal(seen.length, 1)
  assert.equal(seen[0]?.get('cookie'), '__Secure-better-auth.session_token=synthetic')
  assert.equal(seen[0]?.get('range'), 'bytes=1-3')
})

test('读取未结束的请求时取消，释放流且不发送部分数据', { timeout: 1500 }, async (t) => {
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  for (const path of ['/selection/compare', '/items']) {
    const controller = new AbortController()
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(Uint8Array.of(1))
      },
      cancel() {
        cancelled = true
      },
    })
    const init = { method: 'POST', body, duplex: 'half', signal: controller.signal }
    const pending = library(jsonRequest('/api/cy/library/ws/workbenches/cy/projects/p/library' + path, init))
    controller.abort()
    assert.equal((await pending).status, 503)
    assert.equal(cancelled, true)
    assert.equal(upstream.mock.callCount(), 0)
  }
})
