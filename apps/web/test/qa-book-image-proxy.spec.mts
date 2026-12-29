import { expect, test } from '@playwright/test'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { sanitizedEnv } from '../../../infrastructure/database/src/index.mts'
import { startOnFreePort } from '../../../tools/dev/services-harness.mts'
import { webDir, webEntry } from './support/identity-fixtures.mts'

const book =
  '/api/workbench/workspaces/ws_1315e251-28fd-43e2-8b0c-b60e04ea413b/workbenches/cy/books/0123456789abcdef'
const path = book + '/pages/4/image'
const session = 'better-auth.session_token=synthetic'
const headers = { Cookie: session, 'Sec-Fetch-Site': 'same-origin' }
const pageHeaders = {
  'Content-Type': 'image/jpeg',
  'X-Book-Page': '4',
  'X-Page-Number': '4',
  'X-Page-Variant': 'page',
  'X-Image-Width': '40',
  'X-Image-Height': '30',
  'Set-Cookie': 'better-auth.session_token=private-secret',
  'X-Storage-Key': 'private-secret',
}
let web: string
let stop: () => Promise<void>
let reply: (res: ServerResponse) => void
const requests: IncomingMessage[] = []
const server = createServer((req, res) => {
  requests.push(req)
  reply(res)
})
test.beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('loopback')
  const { running, port } = await startOnFreePort({
    args: [webEntry],
    cwd: webDir,
    label: 'CY 图书页图',
    env: (port) => ({
      ...sanitizedEnv({ NODE_ENV: 'production' }),
      NEXT_TELEMETRY_DISABLED: '1',
      OPTISENSUS_WEB_HOST: '127.0.0.1',
      OPTISENSUS_WEB_PORT: String(port),
      OPTISENSUS_API_BASE_URL: 'http://127.0.0.1:' + addr.port,
      OPTISENSUS_PUBLIC_WEB_URL: 'http://127.0.0.1:' + port,
    }),
    health: (port) => 'http://127.0.0.1:' + port + '/api/health',
  })
  web = 'http://127.0.0.1:' + port
  stop = () => running.stop()
})
test.afterAll(async () => {
  server.closeAllConnections()
  server.close()
  await stop?.()
})
test.beforeEach(() => {
  requests.length = 0
  reply = (res) => res.end('unexpected')
})
function get(route = path, extra: Record<string, string> = {}) {
  return fetch(web + route, {
    headers: { ...headers, ...extra },
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  })
}
test('CY-010/011 同源工作台 GET 返回指定页 JPEG，只转发当前会话', async ({ page }) => {
  await page.setViewportSize({ width: 40, height: 30 })
  const jpeg = await page.screenshot({ type: 'jpeg' })
  reply = (res) => {
    res.writeHead(200, { ...pageHeaders, 'Content-Length': jpeg.length })
    res.end(jpeg)
  }
  const r = await get(path, { Cookie: session + '; other=private', Authorization: 'private' })
  expect(r.status).toBe(200)
  expect(Buffer.from(await r.arrayBuffer())).toEqual(jpeg)
  expect(r.headers.get('content-type')).toBe('image/jpeg')
  expect(r.headers.get('x-page-number')).toBe('4')
  expect(r.headers.get('cache-control')).toContain('no-store')
  expect(r.headers.get('x-content-type-options')).toBe('nosniff')
  expect(JSON.stringify([...r.headers])).not.toContain('private-secret')
  expect(r.headers.has('set-cookie')).toBe(false)
  expect(r.headers.has('x-storage-key')).toBe(false)
  expect(requests).toHaveLength(1)
  expect(requests[0]?.url).toBe(path.replace('/api/', '/v1/'))
  expect(requests[0]?.method).toBe('GET')
  expect(requests[0]?.headers.cookie).toBe(session)
  expect(requests[0]?.headers.authorization).toBeUndefined()
  reply = (res) => {
    res.writeHead(403)
    res.end()
  }
  const secure = '__Secure-' + session + '-other'
  expect((await get(path, { Cookie: session + '; ' + secure })).status).toBe(403)
  expect(requests.map((req) => req.headers.cookie)).toEqual([session, secure])
})

test('入口拦截未登录、跨源、错误工作台、伪造页码和额外参数，不访问上游', async () => {
  expect((await get(path, { Cookie: 'other=unused' })).status).toBe(401)
  expect((await get(path, { Origin: 'https://invalid.test' })).status).toBe(403)
  expect((await get(path, { 'Sec-Fetch-Site': 'same-site' })).status).toBe(403)
  for (const invalid of [
    path + '?workspaceId=other',
    path + '?grant=token',
    path + '/extra',
    path.replace('/cy/', '/jm/'),
    path.replace('ws_', 'bad_'),
    path.replace('0123456789abcdef', 'xyz'),
    ...['0', '04', '-1', '1501', '%34', '%2F'].map((p) => path.replace('/4/', '/' + p + '/')),
  ])
    expect((await get(invalid)).status, invalid).toBe(400)
  expect(requests).toHaveLength(0)
})

test('每次重新鉴权，拒绝状态保留且响应脱敏，重定向不跟随', async () => {
  const denied = [400, 401, 403, 404, 409, 410, 422, 500, 302]
  for (const status of denied) {
    reply = (res) => {
      res.writeHead(status, { ...pageHeaders, Location: '/forbidden' })
      res.end('private-secret')
    }
    const r = await get(path, { Cookie: session + status })
    expect(r.status).toBe(status === 302 ? 503 : status === 500 ? 502 : status)
    expect(r.headers.get('cache-control')).toContain('no-store')
    expect(r.headers.has('location')).toBe(false)
    expect(r.headers.has('set-cookie')).toBe(false)
    expect(await r.text()).not.toContain('private-secret')
  }
  expect(requests.map((q) => q.headers.cookie)).toEqual(denied.map((n) => session + n))
  expect(requests.every((q) => q.method === 'GET' && q.url === path.replace('/api/', '/v1/'))).toBe(true)
})

test('拒绝错页、错类型、伪造长度、损坏 JPEG 和非完整响应', async ({ page }) => {
  await page.setViewportSize({ width: 40, height: 30 })
  const jpeg = await page.screenshot({ type: 'jpeg' })
  async function reject(extra: Record<string, string>, body = jpeg, status = 200) {
    reply = (res) => {
      res.writeHead(status, { ...pageHeaders, 'Content-Length': body.length, ...extra, Connection: 'close' })
      res.end(body)
    }
    const r = await get()
    expect(r.status, JSON.stringify(extra)).toBe(502)
    expect(r.headers.get('content-type')).toContain('application/json')
    expect(await r.text()).not.toContain('private-secret')
  }
  reply = (res) => {
    res.writeHead(200, pageHeaders)
    res.end(jpeg)
  }
  expect((await get()).status).toBe(502)
  await reject({ 'Content-Encoding': 'identity' })
  await reject({ 'Content-Type': 'text/html' })
  await reject({ 'X-Page-Number': '5' })
  await reject({ 'X-Book-Page': '5' })
  await reject({ 'X-Page-Variant': 'cover' })
  await reject({ 'X-Image-Width': '41' })
  await reject({ 'Content-Range': 'bytes 0-2/4' })
  await reject({ 'Content-Length': String(16 * 1024 * 1024 + 1) })
  await reject({ 'Content-Length': String(jpeg.length + 10) })
  await reject({}, Buffer.from('private-secret'))
  await reject({}, Buffer.from([255, 216, 255, 217]))
  await reject({}, jpeg.subarray(0, -2))
  await reject({}, jpeg, 206)
})
test('相邻书籍 JSON 保持原行为，不允许通用代理透传图片', async () => {
  reply = (res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{"ok":true}')
  }
  const r = await get(book)
  expect(r.status).toBe(200)
  expect(await r.json()).toEqual({ ok: true })
  reply = (res) => {
    res.writeHead(200, pageHeaders)
    res.end('private-secret')
  }
  const bad = await get(book)
  expect(bad.status).toBe(502)
  expect(await bad.json()).toMatchObject({ code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID' })
})
