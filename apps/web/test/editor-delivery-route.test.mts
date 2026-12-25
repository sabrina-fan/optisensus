import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { GET as workbenchGet } from '../app/api/workbench/[...path]/route.ts'
import { isEditorDeliveryDownloadPath, proxyEditorDeliveryDownload } from '../lib/editor-delivery-proxy.ts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

const DOWNLOAD_PATH =
  '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/exports/exp-1/items/item-1/download'
const UPSTREAM_PATH =
  '/v1/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/exports/exp-1/items/item-1/download'

function sha256Hex(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')
}

function downloadHeaders(input: {
  kind: string
  contentType: string
  fileName: string
  body: string
  sha?: string
  length?: number
}): Record<string, string> {
  return {
    'Content-Type': input.contentType,
    'Content-Disposition': `attachment; filename="${input.fileName}"`,
    'Content-Length': String(input.length ?? Buffer.byteLength(input.body, 'utf8')),
    'X-Content-SHA256': input.sha ?? sha256Hex(input.body),
    'X-Export-Item-Kind': input.kind,
    'Set-Cookie': 'leak=1; Path=/',
  }
}

async function errorCodeOf(response: Response): Promise<{ status: number; code?: string }> {
  const body = (await response.json()) as { code?: string }
  return { status: response.status, ...(body.code === undefined ? {} : { code: body.code }) }
}

const KIND_CASES = [
  { kind: 'video', contentType: 'video/mp4', fileName: 'video.mp4', body: 'synthetic-mp4-bytes' },
  {
    kind: 'subtitle',
    contentType: 'application/x-subrip',
    fileName: 'captions.srt',
    body: '1\n00:00:00,000 --> 00:00:01,000\n字幕\n',
  },
  {
    kind: 'project',
    contentType: 'application/zip',
    fileName: 'project.zip',
    body: 'PK-synthetic-zip-bytes',
  },
]

test('编辑器下载路径识别：仅接受严格 12 段的 CY 导出项路径', () => {
  assert.equal(isEditorDeliveryDownloadPath(DOWNLOAD_PATH), true)
  const wrong = [
    '/api/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/editor/exports/exp-1/items/item-1/download',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/exports/exp-1/items/item-1/download/extra',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/handoffs',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/exports/exp-1/items/item-1/retry',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/exports/exp%2F1/items/item-1/download',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/../editor/exports/exp-1/items/item-1/download',
    '/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/library',
  ]
  for (const path of wrong) assert.equal(isEditorDeliveryDownloadPath(path), false, path)
})

test('编辑器下载代理：MP4、SRT、ZIP 均校验元数据并返回安全响应头', async () => {
  for (const entry of KIND_CASES) {
    let seen: Observation = { body: '' }
    await withUpstream(
      (observation) => {
        seen = observation
        return {
          status: 200,
          headers: downloadHeaders(entry),
          body: entry.body,
        }
      },
      async () => {
        const response = await workbenchGet(
          jsonRequest(DOWNLOAD_PATH, {
            headers: {
              Cookie: 'better-auth.session_token=signed.session',
              'User-Agent': 'cy016-test/1',
            },
          }),
        )
        assert.equal(response.status, 200, await response.clone().text())
        assert.equal(await response.text(), entry.body)
        assert.equal(response.headers.get('content-type'), entry.contentType)
        assert.equal(response.headers.get('content-disposition'), `attachment; filename="${entry.fileName}"`)
        assert.equal(response.headers.get('content-length'), String(Buffer.byteLength(entry.body)))
        assert.equal(response.headers.get('x-content-sha256'), sha256Hex(entry.body))
        assert.equal(response.headers.get('x-export-item-kind'), entry.kind)
        assert.equal(response.headers.get('cache-control'), 'no-store')
        assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
        assert.equal(response.headers.get('set-cookie'), null)
      },
    )
    assert.equal(seen.url, UPSTREAM_PATH)
    assert.equal(seen.cookie, 'better-auth.session_token=signed.session')
    assert.equal(seen.userAgent, 'cy016-test/1')
    assert.equal(seen.method, 'GET')
  }
})

test('编辑器下载代理：透传安全 JSON 错误，屏蔽 5xx 与异常错误体', async () => {
  let upstream: { status: number; headers: Record<string, string>; body: string } = {
    status: 409,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': 'leak=1; Path=/',
    },
    body: JSON.stringify({
      status: 'error',
      code: 'EXPORT_ITEM_NOT_READY',
      message: '导出项尚未就绪，无法下载。',
    }),
  }
  await withUpstream(
    () => upstream,
    async () => {
      const response = await workbenchGet(jsonRequest(DOWNLOAD_PATH))
      assert.equal(response.status, 409)
      assert.deepEqual(await response.json(), {
        status: 'error',
        code: 'EXPORT_ITEM_NOT_READY',
        message: '导出项尚未就绪，无法下载。',
      })
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('set-cookie'), null)
      upstream = { status: 500, headers: { 'Content-Type': 'application/json' }, body: '{"code":"X"}' }
      const failed = await workbenchGet(jsonRequest(DOWNLOAD_PATH))
      assert.deepEqual(await errorCodeOf(failed), {
        status: 503,
        code: 'WORKBENCH_UPSTREAM_UNAVAILABLE',
      })
      upstream = { status: 404, headers: { 'Content-Type': 'text/html' }, body: '<html>not found</html>' }
      const malformed = await workbenchGet(jsonRequest(DOWNLOAD_PATH))
      assert.deepEqual(await errorCodeOf(malformed), {
        status: 502,
        code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID',
      })
    },
  )
})

const TAMPER_CASES: { name: string; mutate: (headers: Record<string, string>) => void }[] = [
  { name: '缺 kind', mutate: (headers) => delete headers['X-Export-Item-Kind'] },
  { name: 'kind 非法', mutate: (headers) => (headers['X-Export-Item-Kind'] = 'pdf') },
  { name: '类型不符', mutate: (headers) => (headers['Content-Type'] = 'application/zip') },
  {
    name: '文件名含路径',
    mutate: (headers) => (headers['Content-Disposition'] = 'attachment; filename="../x.mp4"'),
  },
  {
    name: '非 attachment',
    mutate: (headers) => (headers['Content-Disposition'] = 'inline; filename="video.mp4"'),
  },
  { name: '长度超限', mutate: (headers) => (headers['Content-Length'] = String(300 * 1024 * 1024)) },
  { name: '长度不匹配', mutate: (headers) => (headers['Content-Length'] = '1') },
  { name: '哈希非法', mutate: (headers) => (headers['X-Content-SHA256'] = 'zz') },
  { name: '哈希不匹配', mutate: (headers) => (headers['X-Content-SHA256'] = 'b'.repeat(64)) },
]

test('编辑器下载代理：拒绝被篡改、缺失或超限的上游元数据', async () => {
  const base = KIND_CASES[0]!
  for (const tamper of TAMPER_CASES) {
    await withUpstream(
      () => {
        const headers = downloadHeaders(base)
        tamper.mutate(headers)
        return { status: 200, headers, body: base.body }
      },
      async () => {
        const response = await workbenchGet(jsonRequest(DOWNLOAD_PATH))
        assert.deepEqual(
          await errorCodeOf(response),
          { status: 502, code: 'WORKBENCH_UPSTREAM_RESPONSE_INVALID' },
          tamper.name,
        )
      },
    )
  }
})

test('编辑器下载代理：拒绝错误方法与非法路径', async () => {
  const method = await proxyEditorDeliveryDownload(
    new Request(`http://127.0.0.1${DOWNLOAD_PATH}`, { method: 'POST' }),
  )
  assert.deepEqual(await errorCodeOf(method), {
    status: 405,
    code: 'WORKBENCH_METHOD_NOT_ALLOWED',
  })
  assert.equal(method.headers.get('allow'), 'GET')
  const traversal = await proxyEditorDeliveryDownload(
    new Request(
      'http://127.0.0.1/api/workbench/workspaces/ws-1/workbenches/cy/projects/prj-1/editor/exports/exp%2F../items/item-1/download',
    ),
  )
  assert.deepEqual(await errorCodeOf(traversal), {
    status: 400,
    code: 'WORKBENCH_INVALID_PATH',
  })
  const short = await proxyEditorDeliveryDownload(
    new Request('http://127.0.0.1/api/workbench/workspaces/ws-1/editor/exports/exp-1/items/item-1/download'),
  )
  assert.deepEqual(await errorCodeOf(short), {
    status: 400,
    code: 'WORKBENCH_INVALID_PATH',
  })
})
