import assert from 'node:assert/strict'
import test from 'node:test'
import { proxyCanvasArchiveToBusinessApi } from '../lib/canvas-archive-proxy.ts'
import * as media from './support/canvas-archive-preview.mts'
import { jsonRequest, withUpstream } from './support/route-upstream.mts'

const sessionCookie = 'better-auth.session_token=synthetic'
const sameOriginHeaders = {
  Origin: 'http://127.0.0.1',
  'Sec-Fetch-Site': 'same-origin',
}

type UpstreamReply = {
  status: number
  headers?: Record<string, string | string[]>
  body?: string
}

function jsonReply(status: number, body: unknown): UpstreamReply {
  return {
    status,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function writeHeaders(): Record<string, string> {
  return { ...sameOriginHeaders, Cookie: sessionCookie, 'Content-Type': 'application/json' }
}

function proxy(path: string, init?: RequestInit): Promise<Response> {
  return proxyCanvasArchiveToBusinessApi(jsonRequest(path, init))
}

async function errorCodeOf(response: Response): Promise<string> {
  return ((await response.json()) as { code: string }).code
}

test('IC-001-B 画布归档代理转发导出请求并返回安全 ZIP 响应头', async () => {
  let observedCookie: string | undefined
  let observedUrl: string | undefined
  const zipBody = 'PK\u0003\u0004synthetic-archive'
  await withUpstream(
    (observation) => {
      observedCookie = observation.cookie
      observedUrl = observation.url
      return {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="canvas-prj_1.zip"',
          'X-Canvas-Version': '3',
          'Cache-Control': 'public, max-age=999',
          'Set-Cookie': 'leaked=1',
          'X-Internal': 'secret',
        },
        body: zipBody,
      }
    },
    async () => {
      const response = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/archive?download=1', {
        method: 'GET',
        headers: {
          Accept: 'application/zip',
          Cookie: sessionCookie,
          'User-Agent': 'synthetic-agent',
        },
      })
      assert.equal(response.status, 200)
      assert.equal(
        observedUrl,
        '/v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/archive?download=1',
      )
      assert.equal(observedCookie, sessionCookie)
      assert.equal(response.headers.get('content-type'), 'application/zip')
      assert.equal(response.headers.get('content-disposition'), 'attachment; filename="canvas-prj_1.zip"')
      assert.equal(response.headers.get('x-canvas-version'), '3')
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(response.headers.get('set-cookie'), null)
      assert.equal(response.headers.get('x-internal'), null)
      assert.equal(await response.text(), zipBody)
    },
  )
})

test('IC-001-B 画布归档代理转发导入正文并透传 422 报告', async () => {
  let observedBody = ''
  let observedContentType: string | undefined
  const reportBody = JSON.stringify({
    code: 'CANVAS_ARCHIVE_REJECTED',
    message: '画布归档未通过校验',
    report: {
      ready: false,
      findings: [
        { code: 'MISSING_MEDIA', severity: 'error', message: '缺少媒体', location: 'projects.json' },
      ],
      missingMedia: [{ expectedPath: 'projects/legacy/files/audio_four.wav', reason: 'member_missing' }],
    },
  })
  await withUpstream(
    (observation) => {
      observedBody = observation.body
      observedContentType = observation.contentType
      return {
        status: 422,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: reportBody,
      }
    },
    async () => {
      const payload = JSON.stringify({
        archiveBase64: 'UEsDBA==',
        fileName: 'fixture.zip',
        archiveSha256: 'a'.repeat(64),
      })
      const response = await proxy('/api/ic/canvas/ws_1/canvases/archive/import', {
        method: 'POST',
        headers: writeHeaders(),
        body: payload,
      })
      assert.equal(response.status, 422)
      assert.equal(observedBody, payload)
      assert.equal(observedContentType, 'application/json')
      const parsed = (await response.json()) as {
        code: string
        report: { ready: boolean; missingMedia: Array<{ expectedPath: string }> }
      }
      assert.equal(parsed.code, 'CANVAS_ARCHIVE_REJECTED')
      assert.equal(parsed.report.ready, false)
      assert.equal(parsed.report.missingMedia[0]?.expectedPath, 'projects/legacy/files/audio_four.wav')
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    },
  )
})

test('IC-001-B 画布归档代理映射列表、改名与文档保存请求', async () => {
  const observations: { method: string | undefined; url: string | undefined }[] = []
  const replies = [
    jsonReply(200, { status: 'ok', canvases: [] }),
    jsonReply(200, { status: 'ok', canvas: { id: 'prj_1' } }),
    jsonReply(200, { status: 'ok', canvas: { id: 'prj_1', version: 2 } }),
  ]
  await withUpstream(
    (observation) => {
      observations.push({ method: observation.method, url: observation.url })
      return replies.shift() ?? { status: 500 }
    },
    async () => {
      const list = await proxy('/api/ic/canvas/ws_1/canvases?includeDeleted=true', {
        method: 'GET',
        headers: { Cookie: sessionCookie },
      })
      assert.equal(list.status, 200)
      const rename = await proxy('/api/ic/canvas/ws_1/canvases/prj_1', {
        method: 'PATCH',
        headers: writeHeaders(),
        body: JSON.stringify({ expectedVersion: 1, name: '新名称' }),
      })
      assert.equal(rename.status, 200)
      const save = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/document', {
        method: 'PUT',
        headers: writeHeaders(),
        body: JSON.stringify({
          expectedVersion: 1,
          document: { viewport: { x: 0, y: 0, k: 0.5 } },
        }),
      })
      assert.equal(save.status, 200)
      assert.deepEqual(
        observations.map((item) => `${item.method} ${item.url}`),
        [
          'GET /v1/workbench/workspaces/ws_1/workbenches/ic/canvases?includeDeleted=true',
          'PATCH /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1',
          'PUT /v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/document',
        ],
      )
    },
  )
})

test('IC-001-B 画布归档代理透传媒体冲突响应', async () => {
  const reply = jsonReply(409, {
    code: 'CANVAS_MEDIA_UNAVAILABLE',
    message: '画布媒体无法导出',
    issues: [
      {
        storageKey: 'video:one',
        path: 'projects/a.mp4',
        code: 'MEDIA_VERSION_NOT_FOUND',
        message: '媒体版本不可用',
      },
    ],
  })
  await withUpstream(
    () => reply,
    async () => {
      const conflict = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/archive', {
        method: 'GET',
        headers: { Accept: 'application/zip', Cookie: sessionCookie },
      })
      assert.equal(conflict.status, 409)
      assert.equal(conflict.headers.get('content-type'), 'application/json; charset=utf-8')
      const body = (await conflict.json()) as { issues: Array<{ code: string }> }
      assert.equal(body.issues[0]?.code, 'MEDIA_VERSION_NOT_FOUND')
    },
  )
})

test('IC-001-B 画布归档代理拒绝跨源写请求', async () => {
  let upstreamCalls = 0
  await withUpstream(
    () => {
      upstreamCalls += 1
      return jsonReply(200, { status: 'ok' })
    },
    async () => {
      const crossOrigin = await proxy('/api/ic/canvas/ws_1/canvases/archive/import', {
        method: 'POST',
        headers: {
          Origin: 'http://evil.example.test',
          'Sec-Fetch-Site': 'cross-site',
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
      assert.equal(crossOrigin.status, 403)
      assert.equal(await errorCodeOf(crossOrigin), 'CANVAS_ARCHIVE_ORIGIN_FORBIDDEN')

      const crossSite = await proxy('/api/ic/canvas/ws_1/canvases/prj_1', {
        method: 'PATCH',
        headers: { 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(crossSite.status, 403)
      assert.equal(upstreamCalls, 0)
    },
  )
})

test('IC-003 画布代理转发取帧请求并透传无法定位错误', async () => {
  const observations: { method: string | undefined; url: string | undefined; body: string }[] = []
  const replies = [
    jsonReply(200, {
      status: 'ok',
      canvas: { id: 'prj_1', version: 2 },
      frame: { nodeId: 'frame-current-1' },
    }),
    jsonReply(422, { code: 'CANVAS_FRAME_UNLOCATABLE', message: '无法定位当前帧：播放时间超出视频范围' }),
  ]
  await withUpstream(
    (observation) => {
      observations.push({
        method: observation.method,
        url: observation.url,
        body: observation.body,
      })
      return replies.shift() ?? { status: 500 }
    },
    async () => {
      const payload = JSON.stringify({
        expectedVersion: 1,
        sourceNodeId: 'video-1',
        frame: 'current',
        currentTime: 0.75,
      })
      const ok = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/media/frame', {
        method: 'POST',
        headers: writeHeaders(),
        body: payload,
      })
      assert.equal(ok.status, 200)
      assert.equal((await ok.json()).frame.nodeId, 'frame-current-1')
      const rejected = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/media/frame', {
        method: 'POST',
        headers: writeHeaders(),
        body: payload,
      })
      assert.equal(rejected.status, 422)
      assert.equal(await errorCodeOf(rejected), 'CANVAS_FRAME_UNLOCATABLE')
      assert.deepEqual(observations, [
        {
          method: 'POST',
          url: '/v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/media/frame',
          body: payload,
        },
        {
          method: 'POST',
          url: '/v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/media/frame',
          body: payload,
        },
      ])
    },
  )
})

test('IC-001-B 画布归档代理拒绝非法路径、不支持方法与超限正文', async () => {
  let upstreamCalls = 0
  const largeLength = String(92 * 1024 * 1024 + 1)
  await withUpstream(
    () => {
      upstreamCalls += 1
      return jsonReply(200, { status: 'ok' })
    },
    async () => {
      for (const path of [
        '/api/ic/canvas/ws_1',
        '/api/ic/canvas/ws_1/other',
        '/api/ic/canvas/ws_1/canvases/archive',
        '/api/ic/canvas/ws_1/canvases/%2e%2e/archive',
        '/api/ic/canvas/ws_1/canvases/prj_1/%2Farchive',
        '/api/ic/canvas/ws_1/canvases/prj_1/archive/extra',
        '/api/ic/canvas/ws_1/canvases/prj_1/unknown',
        '/api/ic/canvas/ws_1/canvases/archive/other',
        '/api/ic/canvas/ws_1/canvases/prj_1/media/other',
        '/api/ic/canvas/ws_1/canvases/prj_1/other/frame',
        '/api/ic/canvas/ws_1/canvases/archive/media/frame',
        '/api/ic/canvas/ws_1/canvases/prj_1/media/frame/extra',
      ]) {
        const response = await proxy(path)
        assert.equal(response.status, 400, path)
        assert.equal(await errorCodeOf(response), 'CANVAS_ARCHIVE_INVALID_PATH')
      }

      for (const method of ['OPTIONS', 'HEAD']) {
        const response = await proxy('/api/ic/canvas/ws_1/canvases', { method })
        assert.equal(response.status, 405)
        assert.equal(response.headers.get('allow'), 'GET, POST, PATCH, PUT, DELETE')
        assert.equal(await errorCodeOf(response), 'CANVAS_ARCHIVE_METHOD_NOT_ALLOWED')
      }

      const oversized = await proxy('/api/ic/canvas/ws_1/canvases/archive/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': largeLength,
        },
      })
      assert.equal(oversized.status, 413)
      assert.equal(await errorCodeOf(oversized), 'CANVAS_ARCHIVE_PAYLOAD_TOO_LARGE')
      assert.equal(upstreamCalls, 0)
    },
  )
})

test('IC-001-B 画布归档代理对上游异常响应返回受控错误', async () => {
  const replies: UpstreamReply[] = [
    jsonReply(500, { code: 'INTERNAL' }),
    {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
      body: '<html>unexpected</html>',
    },
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      body: '[]',
    },
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      body: '{"status":"ok"}',
    },
    {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="../../evil.zip"',
        'X-Canvas-Version': '1',
      },
      body: 'PK\u0003\u0004',
    },
  ]
  await withUpstream(
    () => replies.shift() ?? { status: 500 },
    async () => {
      const failed = await proxy('/api/ic/canvas/ws_1/canvases')
      assert.equal(failed.status, 503)
      assert.equal(await errorCodeOf(failed), 'CANVAS_ARCHIVE_UPSTREAM_UNAVAILABLE')

      const html = await proxy('/api/ic/canvas/ws_1/canvases')
      assert.equal(html.status, 502)
      assert.equal(await errorCodeOf(html), 'CANVAS_ARCHIVE_UPSTREAM_RESPONSE_INVALID')

      const arrayBody = await proxy('/api/ic/canvas/ws_1/canvases')
      assert.equal(arrayBody.status, 502)

      const notZip = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/archive')
      assert.equal(notZip.status, 502)
      assert.equal(await errorCodeOf(notZip), 'CANVAS_ARCHIVE_UPSTREAM_RESPONSE_INVALID')

      const unsafeDisposition = await proxy('/api/ic/canvas/ws_1/canvases/prj_1/archive')
      assert.equal(unsafeDisposition.status, 502)
    },
  )
})

test('IC-001-B 画布归档代理对不可达上游返回 503', async () => {
  const previous = process.env.OPTISENSUS_API_BASE_URL
  process.env.OPTISENSUS_API_BASE_URL = 'http://127.0.0.1:1'
  try {
    const unavailable = await proxy('/api/ic/canvas/ws_1/canvases')
    assert.equal(unavailable.status, 503)
    assert.equal(await errorCodeOf(unavailable), 'CANVAS_ARCHIVE_UPSTREAM_UNAVAILABLE')
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = previous
  }
})

test('IC-003 归档预览只发会话和定位参数，原样流出媒体并重建安全头', media.fullPreview)
test('IC-003 单 Range 透传，区间与请求一致，416 仅保留总长', media.singleRange)
test('IC-003 预览拒绝畸形路径、越权和不合法查询，不请求上游', media.invalidRequests)
test('IC-003 逐块传送，提前关闭取消上游，短读、超长、内部错误在流上安全失败', media.streamLimits)
test('IC-003 归档预览拒绝危险格式、伪造区间与过量声明，清除私密错误', media.invalidReplies)
test('IC-003 预览媒体类型和请求头白名单，浏览器中断传给上游', media.abortPreview)

const pngPath = '/api/ic/canvas/ws_1/canvases/prj_1/media/png?expectedVersion=2'
const pngQuery = pngPath + '&nodeId=crop_1&sha256=' + 'a'.repeat(64) + '&x=-3.25&y=6'
const tileQuery = pngPath + '&sourceNodeId=source_1'
const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255])
const tileBytes = new Uint8Array([80, 75, 3, 4, 0, 254])

test('IC-002/003 同源单图和成组切图保持二进制、会话、来源与画布版本，撤权拒绝不重发', async (t) => {
  const network = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string | URL | Request, _init?: RequestInit) =>
      Response.json({ code: 'ROLE_FORBIDDEN' }, { status: 403 }),
  )
  await withUpstream(
    () => jsonReply(500, {}),
    async (base) => {
      const inputs = [
        [pngQuery, 'image/png', pngBytes, 'image/png'],
        [pngQuery + '&sourceNodeId=local', 'image/png', pngBytes, 'image/png'],
        [tileQuery, 'application/zip', tileBytes, 'application/octet-stream'],
      ] as const
      for (const [path, contentType, body, forwarded] of inputs) {
        const headers = { ...writeHeaders(), 'Content-Type': contentType }
        const response = await proxy(path, { method: 'POST', headers, body })
        assert.equal(response.status, 403)
        assert.equal(await errorCodeOf(response), 'ROLE_FORBIDDEN')
        const args = network.mock.calls.at(-1)?.arguments
        assert.ok(args?.[1])
        const [url, request] = args
        assert.equal(
          url,
          base +
            '/v1/workbench/workspaces/ws_1/workbenches/ic/canvases/prj_1/media/png?' +
            path.split('?')[1],
        )
        assert.equal(request.method, 'POST')
        assert.equal(request.redirect, 'error')
        assert.equal(new Headers(request.headers).get('content-type'), forwarded)
        assert.equal(new Headers(request.headers).get('cookie'), sessionCookie)
        assert.ok(request.body instanceof ArrayBuffer)
        assert.deepEqual(new Uint8Array(request.body), body)
      }
      assert.equal(network.mock.callCount(), inputs.length)
    },
  )
})

test('IC-002/003 代理拒绝跨域、非法路径和参数、错型或超限图包，零转发', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const headers = { ...writeHeaders(), 'Content-Type': 'image/png' }
  const upload = { method: 'POST', headers, body: pngBytes }
  await withUpstream(
    () => jsonReply(500, {}),
    async () => {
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
    },
  )
})
