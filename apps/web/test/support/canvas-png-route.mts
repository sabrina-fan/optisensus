import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { proxyCanvasArchiveToBusinessApi } from '../../lib/canvas-archive-proxy.ts'
import { jsonRequest, withUpstream } from './route-upstream.mts'

const sessionCookie = 'better-auth.session_token=synthetic'
const headersForUpload = {
  Origin: 'http://127.0.0.1',
  'Sec-Fetch-Site': 'same-origin',
  Cookie: sessionCookie,
}
const unexpected = () => ({ status: 500 })

function proxy(path: string, request: RequestInit) {
  return proxyCanvasArchiveToBusinessApi(jsonRequest(path, request))
}

const pngPath = '/api/ic/canvas/ws_1/canvases/prj_1/media/png?expectedVersion=2'
const pngQuery = pngPath + '&nodeId=crop_1&sha256=' + 'a'.repeat(64) + '&x=-3.25&y=6'
const tileQuery = pngPath + '&sourceNodeId=source_1'
const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255])
const tileBytes = new Uint8Array([80, 75, 3, 4, 0, 254])

export async function forwardImages(t: TestContext) {
  const network = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json({ code: 'ROLE_FORBIDDEN' }, { status: 403 }),
  )
  await withUpstream(unexpected, async (base) => {
    const inputs = [
      [pngQuery, 'image/png', pngBytes, 'image/png'],
      [pngQuery + '&sourceNodeId=local', 'image/png', pngBytes, 'image/png'],
      [tileQuery, 'application/zip', tileBytes, 'application/octet-stream'],
    ] as const
    for (const [path, contentType, body, forwarded] of inputs) {
      const headers = { ...headersForUpload, 'Content-Type': contentType }
      const response = await proxy(path, { method: 'POST', headers, body })
      assert.equal(response.status, 403)
      assert.deepEqual(await response.json(), { code: 'ROLE_FORBIDDEN' })
      const args = network.mock.calls.at(-1)?.arguments
      assert.ok(args?.[1])
      const [url, request] = args
      assert.equal(
        url,
        base + '/v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/media/png?' + path.split('?')[1],
      )
      assert.equal(request.method, 'POST')
      assert.equal(request.redirect, 'error')
      assert.equal(new Headers(request.headers).get('content-type'), forwarded)
      assert.equal(new Headers(request.headers).get('cookie'), sessionCookie)
      assert.ok(request.body instanceof ArrayBuffer)
      assert.deepEqual(new Uint8Array(request.body), body)
    }
    assert.equal(network.mock.callCount(), inputs.length)
  })
}

export async function rejectImages(t: TestContext) {
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const headers = { ...headersForUpload, 'Content-Type': 'image/png' }
  const upload = { method: 'POST', headers, body: pngBytes }
  await withUpstream(unexpected, async () => {
    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
      const response = await proxy(pngQuery, { method, headers })
      assert.equal(response.status, 405)
      assert.equal(response.headers.get('allow'), 'POST')
    }
    for (const path of [
      pngQuery.replace('prj_1', 'archive'),
      pngQuery + '&x=9',
      pngQuery + '&url=1',
      pngPath,
      pngQuery.replace('Version=2', 'Version=0'),
      pngQuery.replace('crop_1', 'abc%2Fxyz'),
      pngQuery.replace('sha256=a', 'sha256=g'),
      pngQuery.replace('-3.25', 'Infinity'),
      pngQuery + '&sourceNodeId=crop_1',
      tileQuery,
    ])
      assert.equal((await proxy(path, upload)).status, 400)
    const post = (extra: Record<string, string>, body = pngBytes, path = pngQuery) =>
      proxy(path, { ...upload, headers: { ...headers, ...extra }, body })
    assert.equal(
      (await post({ Origin: 'https://invalid.example', 'Sec-Fetch-Site': 'cross-site' })).status,
      403,
    )
    assert.equal((await post({ 'Content-Length': String(64 * 1024 * 1024 + 1) })).status, 413)
    assert.equal((await post({ 'Content-Type': 'application/octet-stream' })).status, 400)
    assert.equal((await post({ 'Content-Type': 'application/zip' }, tileBytes)).status, 400)
    assert.equal((await post({ 'Content-Type': 'application/zip' }, pngBytes, tileQuery)).status, 400)
    assert.equal((await post({}, tileBytes)).status, 400)
    assert.equal(network.mock.callCount(), 0)
  })
}
