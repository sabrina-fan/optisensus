import assert from 'node:assert/strict'
import { test } from 'node:test'
import { proxyCanvasArchiveToBusinessApi as proxy } from '../lib/canvas-archive-proxy.ts'
import { jsonRequest, withUpstream } from './support/route-upstream.mts'

const root = '/api/ic/canvas/ws/canvases/c1/assistant/media/'
const payload = { turnKey: 'media-1', grantId: 'grant', profileKey: 'chat', page: 1 }
const headers = { Origin: 'http://127.0.0.1', Cookie: 'test=local', 'Content-Type': 'application/json' }
function send(path: string, body: unknown = payload) {
  return proxy(jsonRequest(root + path, { method: 'POST', headers, body: JSON.stringify(body) }))
}
test('IC-010 结果仅允许同源 POST、原授权和有效页号，媒体响应禁止缓存', async () => {
  let hits = 0
  await withUpstream(
    (req) => {
      hits++
      assert.equal(req.cookie, 'test=local')
      assert.deepEqual(JSON.parse(req.body), payload)
      if (req.url?.endsWith('/result'))
        return { status: 200, headers: { 'Content-Type': 'application/json' }, body: '{"status":"ok"}' }
      return { status: 200, headers: { 'Content-Type': 'image/jpeg', 'X-Secret': 'private' }, body: 'sample' }
    },
    async () => {
      assert.equal((await send('result')).status, 200)
      const file = await send('file')
      assert.equal(await file.text(), 'sample')
      assert.equal(file.headers.get('cache-control'), 'no-store')
      assert.equal(file.headers.get('x-secret'), null)
      assert.equal((await proxy(jsonRequest(root + 'file'))).status, 405)
      for (const bad of [
        { ...payload, page: 0 },
        { ...payload, page: 201 },
        { ...payload, url: 'file:' },
        { ...payload, grantId: '' },
      ])
        assert.equal((await send('file', bad)).status, 400)
      assert.equal((await send('file?a=b')).status, 400)
      assert.equal((await send('file/extra')).status, 400)
      assert.equal(hits, 2)
    },
  )
})
test('IC-010 非媒体或超限响应不透传', async () => {
  for (const headers of [
    { 'Content-Type': 'text/html' },
    { 'Content-Type': 'video/mp4', 'Content-Length': '67108865' },
  ]) {
    await withUpstream(
      () => ({ status: 200, headers, body: 'private' }),
      async () => {
        const res = await send('file')
        assert.equal(res.status, 502)
        assert.ok(!(await res.text()).includes('private'))
      },
    )
  }
})
