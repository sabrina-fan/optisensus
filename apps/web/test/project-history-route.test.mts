import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { GET as workbenchGet } from '../app/api/workbench/[...path]/route.ts'
import { isProjectHistoryAccessPath, proxyProjectHistoryAccess } from '../lib/project-history-proxy.ts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

const ACCESS_PATH = '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history/access/grant-1'
const UPSTREAM_PATH = '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history/access/grant-1'

function sha256Hex(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')
}

function accessHeaders(input: {
  body: string
  contentType?: string
  disposition?: string
  length?: number
  sha?: string
  expiresAt?: string
}): Record<string, string> {
  return {
    'Content-Type': input.contentType ?? 'video/mp4',
    'Content-Disposition': input.disposition ?? 'inline; filename="V1.mp4"; filename*=UTF-8\'\'V1.mp4',
    'Content-Length': String(input.length ?? Buffer.byteLength(input.body, 'utf8')),
    'X-Content-SHA256': input.sha ?? sha256Hex(input.body),
    'X-History-Access-Expires-At': input.expiresAt ?? '2026-12-25T12:10:00.000Z',
    'Cache-Control': 'public, max-age=3600',
    'Set-Cookie': 'leak=1; Path=/',
  }
}

async function errorBody(response: Response): Promise<{ status: number; code?: string }> {
  const body = (await response.json()) as { code?: string }
  return { status: response.status, ...(body.code === undefined ? {} : { code: body.code }) }
}

test('历史访问代理：仅接受严格 9 段的 CY 历史 access 路径', () => {
  assert.equal(isProjectHistoryAccessPath(ACCESS_PATH), true)
  const wrong = [
    '/api/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/history/access/grant-1',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history/access/grant-1/extra',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history/items/grant-1',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history/access/grant%2F1',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/../history/access/grant-1',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history/access/',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/history',
  ]
  for (const path of wrong) assert.equal(isProjectHistoryAccessPath(path), false, path)
})

test('历史访问代理：校验成片字节、摘要和到期头并清除不安全上游头', async () => {
  const body = 'synthetic-history-mp4-bytes'
  let seen: Observation = { body: '' }
  await withUpstream(
    (observation) => {
      seen = observation
      return { status: 200, headers: accessHeaders({ body }), body }
    },
    async () => {
      const response = await workbenchGet(
        jsonRequest(ACCESS_PATH, {
          headers: {
            Cookie: 'better-auth.session_token=signed.session',
            'User-Agent': 'cy008-test/1',
          },
        }),
      )
      assert.equal(response.status, 200, await response.clone().text())
      assert.equal(await response.text(), body)
      assert.equal(response.headers.get('content-type'), 'video/mp4')
      assert.equal(
        response.headers.get('content-disposition'),
        'inline; filename="V1.mp4"; filename*=UTF-8\'\'V1.mp4',
      )
      assert.equal(response.headers.get('content-length'), String(Buffer.byteLength(body)))
      assert.equal(response.headers.get('x-content-sha256'), sha256Hex(body))
      assert.equal(response.headers.get('x-history-access-expires-at'), '2026-12-25T12:10:00.000Z')
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(response.headers.get('set-cookie'), null)
    },
  )
  assert.equal(seen.url, UPSTREAM_PATH)
  assert.equal(seen.method, 'GET')
  assert.equal(seen.cookie, 'better-auth.session_token=signed.session')
  assert.equal(seen.userAgent, 'cy008-test/1')
})

test('历史访问代理：透传 4xx JSON 拒绝并屏蔽 5xx 与非法上游元数据', async () => {
  const expired = {
    status: 'error',
    code: 'HISTORY_ACCESS_EXPIRED',
    message: '访问链接已过期，请重新获取',
  }
  let upstream: { status: number; headers: Record<string, string>; body: string } = {
    status: 410,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'leak=1; Path=/' },
    body: JSON.stringify(expired),
  }
  await withUpstream(
    () => upstream,
    async () => {
      const rejected = await workbenchGet(jsonRequest(ACCESS_PATH))
      assert.equal(rejected.status, 410)
      assert.deepEqual(await rejected.json(), expired)
      assert.equal(rejected.headers.get('cache-control'), 'no-store')
      assert.equal(rejected.headers.get('set-cookie'), null)

      upstream = { status: 503, headers: { 'Content-Type': 'application/json' }, body: '{"code":"X"}' }
      assert.deepEqual(await errorBody(await workbenchGet(jsonRequest(ACCESS_PATH))), {
        status: 503,
        code: 'WORKBENCH_UPSTREAM_UNAVAILABLE',
      })

      upstream = { status: 410, headers: { 'Content-Type': 'text/html' }, body: '<html>expired</html>' }
      assert.deepEqual(await errorBody(await workbenchGet(jsonRequest(ACCESS_PATH))), {
        status: 502,
        code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID',
      })
    },
  )
})

const TAMPER_CASES: { name: string; mutate: (headers: Record<string, string>) => void; body?: string }[] = [
  { name: '缺类型', mutate: (headers) => delete headers['Content-Type'] },
  { name: '类型不符', mutate: (headers) => (headers['Content-Type'] = 'text/html') },
  {
    name: '非 inline/attachment',
    mutate: (headers) =>
      (headers['Content-Disposition'] = 'form-data; filename="V1.mp4"; filename*=UTF-8\'\'V1.mp4'),
  },
  {
    name: '文件名含路径',
    mutate: (headers) =>
      (headers['Content-Disposition'] = 'inline; filename="../x.mp4"; filename*=UTF-8\'\'x.mp4'),
  },
  {
    name: '文件名* 非法',
    mutate: (headers) =>
      (headers['Content-Disposition'] = 'inline; filename="V1.mp4"; filename*=UTF-8\'\'%2Fetc'),
  },
  { name: '缺长度', mutate: (headers) => delete headers['Content-Length'] },
  { name: '长度不匹配', mutate: (headers) => (headers['Content-Length'] = '1') },
  { name: '缺少摘要', mutate: (headers) => delete headers['X-Content-SHA256'] },
  { name: '摘要非法', mutate: (headers) => (headers['X-Content-SHA256'] = 'zz') },
  { name: '摘要不匹配', mutate: (headers) => (headers['X-Content-SHA256'] = 'b'.repeat(64)) },
  { name: '缺少到期头', mutate: (headers) => delete headers['X-History-Access-Expires-At'] },
  { name: '到期头非法', mutate: (headers) => (headers['X-History-Access-Expires-At'] = 'tomorrow') },
  { name: '到期时间非 ISO', mutate: (headers) => (headers['X-History-Access-Expires-At'] = '2026-12-25') },
]

test('历史访问代理：拒绝被篡改、缺失或越界的上游元数据', async () => {
  for (const tamper of TAMPER_CASES) {
    await withUpstream(
      () => {
        const headers = accessHeaders({ body: 'synthetic-mp4' })
        tamper.mutate(headers)
        return { status: 200, headers, body: 'synthetic-mp4' }
      },
      async () => {
        const response = await workbenchGet(jsonRequest(ACCESS_PATH))
        assert.deepEqual(
          await errorBody(response),
          { status: 502, code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID' },
          tamper.name,
        )
      },
    )
  }
})

test('历史访问代理：拒绝错误方法与非法路径', async () => {
  const method = await proxyProjectHistoryAccess(
    new Request(`http://127.0.0.1${ACCESS_PATH}`, { method: 'POST' }),
  )
  assert.deepEqual(await errorBody(method), { status: 405, code: 'WORKBENCH_METHOD_NOT_ALLOWED' })
  assert.equal(method.headers.get('allow'), 'GET')
  const invalid = await proxyProjectHistoryAccess(
    new Request('http://127.0.0.1/api/workbench/workspaces/ws-1/history/access/grant-1'),
  )
  assert.deepEqual(await errorBody(invalid), { status: 400, code: 'WORKBENCH_INVALID_PATH' })
})
