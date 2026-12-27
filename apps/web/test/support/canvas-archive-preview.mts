import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { proxyCanvasArchiveToBusinessApi } from '../../lib/canvas-archive-proxy.ts'
import { jsonRequest, withUpstream } from './route-upstream.mts'

const sessionCookie = 'better-auth.session_token=synthetic'
const sameOriginHeaders = { Origin: 'http://127.0.0.1', 'Sec-Fetch-Site': 'same-origin' }

function proxy(path: string, init?: RequestInit) {
  return proxyCanvasArchiveToBusinessApi(jsonRequest(path, init))
}

const previewPath = '/api/ic/canvas/ws_1/canvases/prj_1/media/preview'
const preview = previewPath + '?version=3&nodeId=node%3A2'
const previewHeaders = { Cookie: sessionCookie, ...sameOriginHeaders }
const mediaHeaders = { 'Content-Type': 'video/mp4', 'Content-Length': '4', 'Accept-Ranges': 'bytes' }

export async function fullPreview() {
  await withUpstream(
    (request) => {
      assert.equal(request.method, 'GET')
      assert.equal(
        request.url,
        '/v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/media/preview?version=3&nodeId=node%3A2',
      )
      assert.equal(request.cookie, sessionCookie)
      assert.equal(request.origin, undefined)
      assert.notEqual(request.userAgent, 'private')
      return {
        status: 200,
        headers: {
          ...mediaHeaders,
          'Set-Cookie': 'private',
          Location: 'https://invalid.test/?sig=private',
          'X-Storage-Key': 'private',
        },
        body: 'a\u0000bc',
      }
    },
    async () => {
      const result = await proxy(preview, { headers: { ...previewHeaders, 'User-Agent': 'private' } })
      assert.equal(result.status, 200)
      for (const [key, value] of Object.entries(mediaHeaders)) assert.equal(result.headers.get(key), value)
      assert.equal(result.headers.get('cache-control'), 'no-store')
      assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
      assert.doesNotMatch(JSON.stringify([...result.headers]), /private/u)
      assert.deepEqual([...(await result.bytes())], [97, 0, 98, 99])
    },
  )
}

export async function singleRange() {
  const cases = [
    ['bytes=1-2', 'bytes 1-2/4'],
    ['bytes=2-', 'bytes 2-3/4'],
    ['bytes=-2', 'bytes 2-3/4'],
    ['bytes=2-9', 'bytes 2-3/4'],
    ['bytes=4-', 'bytes */4'],
    ['bytes=0-4', 'bytes */4'],
    ['bytes=-5', 'bytes */4'],
  ] as const
  for (const [range, contentRange] of cases) {
    const status = contentRange.includes('*') ? 416 : 206
    await withUpstream(
      (request) => {
        if (request.range !== range) return { status: 400 }
        return {
          status,
          headers: { ...mediaHeaders, 'Content-Range': contentRange, 'Content-Length': '2' },
          body: status === 416 ? 'xx' : 'ab',
        }
      },
      async () => {
        const result = await proxy(preview, { headers: { ...previewHeaders, Range: range } })
        assert.equal(result.status, status)
        assert.equal(result.headers.get('content-range'), contentRange)
        assert.equal(result.headers.get('accept-ranges'), 'bytes')
        assert.equal(result.headers.get('cache-control'), 'no-store')
        assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
        assert.equal(result.headers.get('content-length'), status === 416 ? '0' : '2')
        assert.equal(await result.text(), status === 416 ? '' : 'ab')
      },
    )
  }
}

export async function invalidRequests(t: TestContext) {
  const network = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 500 }))
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
    const denied = await proxy(preview, { method, headers: previewHeaders })
    assert.equal(denied.status, 405)
    assert.equal(denied.headers.get('allow'), 'GET')
  }
  for (const path of [
    previewPath,
    previewPath + '/more?version=1&nodeId=n',
    preview.replace('prj_1', 'archive'),
    preview.replace('prj_1', '%252F'),
    preview.replace('ws_1', '%20'),
    preview + '&version=3',
    preview + '&node%49d=n',
    preview + '&sig=private',
    ...['', '0', '-1', '1e2', '01', '9007199254740992'].map(
      (v) => previewPath + '?version=' + v + '&nodeId=n',
    ),
    ...['', '%zz', '%00', '%2F', '%FF', 'a'.repeat(129)].map((n) => previewPath + '?version=3&nodeId=' + n),
  ])
    assert.equal((await proxy(path, { headers: previewHeaders })).status, 400, path)
  assert.equal((await proxy(preview)).status, 401)
  assert.equal(
    (await proxy(preview, { headers: { ...previewHeaders, Origin: 'https://invalid.test' } })).status,
    403,
  )
  for (const Range of ['bytes=-', 'bytes=-0', 'bytes=2-1', 'bytes=1-2,4-5', 'items=1-2', 'bytes=1e2-']) {
    assert.equal((await proxy(preview, { headers: { ...previewHeaders, Range } })).status, 416)
  }
  assert.equal(network.mock.callCount(), 0)
}

export async function streamLimits(t: TestContext) {
  let source: ReadableStreamDefaultController<Uint8Array>
  let cancelled = 0
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            source = controller
            controller.enqueue(new Uint8Array([255]))
          },
          cancel() {
            cancelled++
          },
        }),
        { headers: mediaHeaders },
      ),
  )
  const result = await proxy(preview, { headers: previewHeaders })
  const reader = result.body!.getReader()
  assert.deepEqual((await reader.read()).value, new Uint8Array([255]))
  await reader.cancel()
  assert.equal(cancelled, 1)
  for (const failure of ['short', 'long', 'error']) {
    const response = await proxy(preview, { headers: previewHeaders })
    if (failure === 'error') source!.error(new Error('private'))
    else {
      if (failure === 'long') source!.enqueue(new Uint8Array(4))
      if (failure === 'short') source!.close()
    }
    await assert.rejects(response.bytes(), { message: 'CANVAS_PREVIEW_STREAM_INVALID' })
  }
  assert.equal(cancelled, 2)
}

export async function invalidReplies(t: TestContext) {
  let cancelled = 0
  let reply: ResponseInit = {}
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('storageKey=private'))
          },
          cancel() {
            cancelled++
          },
        }),
        reply,
      ),
  )
  async function reject(status: number, headers: Record<string, string>, expected = 502, range = '') {
    const count = cancelled
    reply = {
      status,
      headers: { ...mediaHeaders, ...headers, Location: 'https://invalid.test/?sig=private' },
    }
    const result = await proxy(preview, {
      headers: range ? { ...previewHeaders, Range: range } : previewHeaders,
    })
    assert.equal(result.status, expected)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    assert.doesNotMatch(JSON.stringify([...result.headers]) + (await result.text()), /private|storageKey/u)
    assert.equal(cancelled, count + 1)
  }
  for (const type of [
    'image/svg+xml',
    'text/html',
    'image/png;sig=private',
    'video/mp4, audio/mpeg',
    'application/zip',
    'application/json',
  ]) {
    await reject(200, { 'Content-Type': type })
  }
  for (const length of ['', '0', '1e3', '536870913']) await reject(200, { 'Content-Length': length })
  await reject(200, { 'Content-Encoding': 'gzip' })
  await reject(200, { 'Accept-Ranges': 'none' })
  await reject(200, { 'Content-Range': 'bytes 0-3/4' })
  await reject(200, {}, 502, 'bytes=0-3')
  await reject(206, { 'Content-Range': 'bytes 0-3/4' })
  for (const value of ['', 'bytes 0-3/4', 'bytes 1-3/5', 'bytes 1-4/4', 'bytes 1-4/536870913']) {
    await reject(206, { 'Content-Range': value }, 502, 'bytes=1-4')
  }
  await reject(416, { 'Content-Range': 'bytes */private' }, 502, 'bytes=9-')
  await reject(416, { 'Content-Range': 'bytes */20' }, 502, 'bytes=9-')
  await reject(302, {})
  for (const status of [401, 403, 404, 409, 410])
    await reject(status, { 'Content-Type': 'application/json' }, status)
}

export async function abortPreview(t: TestContext) {
  let type = ''
  let sent: RequestInit = {}
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    sent = init
    return new Response('abcd', { headers: { ...mediaHeaders, 'Content-Type': type } })
  })
  for (type of [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'audio/mpeg',
    'audio/wav',
    'audio/mp4',
    'audio/aac',
    'audio/ogg',
    'audio/flac',
    'audio/webm',
  ]) {
    const abort = new AbortController()
    const result = await proxy(preview, {
      signal: abort.signal,
      headers: {
        Cookie: sessionCookie + '; other=private',
        Authorization: 'private',
        Referer: 'https://invalid.test/?sig=private',
        'X-Storage-Key': 'private',
      },
    })
    assert.equal(result.headers.get('content-type'), type)
    assert.equal(sent.cache, 'no-store')
    assert.equal(sent.redirect, 'error')
    assert.deepEqual(Object.fromEntries(new Headers(sent.headers)), {
      'accept-encoding': 'identity',
      cookie: sessionCookie,
    })
    abort.abort()
    assert.equal(sent.signal?.aborted, true)
    await result.body?.cancel()
  }
}
