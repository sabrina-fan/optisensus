import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test } from 'node:test'
import { proxyCanvasArchiveToBusinessApi } from '../lib/canvas-archive-proxy.ts'
import { proxyFrameJobsToBusinessApi } from '../lib/frame-jobs-proxy.ts'
import { proxyToBusinessApi } from '../lib/identity-proxy.ts'
import { proxyLibraryToBusinessApi } from '../lib/library-proxy.ts'

type RequestStream = { readonly request: Request; readonly cancelled: () => boolean }

function streamedRequest(
  path: string,
  size: number,
  contentType = 'application/json',
  method = 'POST',
): RequestStream {
  let cancelled = false
  const chunk = new Uint8Array(size)
  chunk.fill(0x61)
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(chunk)
    },
    cancel() {
      cancelled = true
    },
  })
  const request = new Request(`http://127.0.0.1${path}`, {
    method,
    headers: {
      'Content-Type': contentType,
      Origin: 'http://127.0.0.1',
      'Sec-Fetch-Site': 'same-origin',
    },
    body,
    duplex: 'half',
  } as RequestInit)
  return { request, cancelled: () => cancelled }
}

function withDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} 超时`)), ms)
    timer.unref()
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

async function waitUntil(predicate: () => boolean, label: string, ms = 1000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`等待超时：${label}`)
}

async function withEnv<T>(name: string, value: string, run: () => Promise<T>): Promise<T> {
  const previous = process.env[name]
  process.env[name] = value
  try {
    return await run()
  } finally {
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  }
}

async function withServer<T>(
  handler: (response: ServerResponse) => void,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  return withInspectingServer((_request, response) => handler(response), run)
}

async function withInspectingServer<T>(
  handler: (request: IncomingMessage, response: ServerResponse) => void,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const baseUrl = `http://127.0.0.1:${address.port}`
  try {
    return await withEnv('OPTISENSUS_API_BASE_URL', baseUrl, () => run(baseUrl))
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('W7 BFF 对无 Content-Length 的超限 JSON 流提前拒绝并取消读取', async () => {
  const auth = streamedRequest('/api/auth/sign-in/email', 64 * 1024 + 1)
  try {
    const response = await withDeadline(proxyToBusinessApi(auth.request, 'auth'), 800, '认证超限请求')
    assert.equal(response.status, 413)
    assert.equal(((await response.json()) as { code: string }).code, 'AUTH_PAYLOAD_TOO_LARGE')
    assert.equal(auth.cancelled(), true)
  } finally {
    await auth.request.body?.cancel().catch(() => undefined)
  }

  const workbench = streamedRequest(
    '/api/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/deliveries',
    1024 * 1024 + 1,
  )
  try {
    const response = await withDeadline(
      proxyToBusinessApi(workbench.request, 'workbench'),
      800,
      '工作台超限请求',
    )
    assert.equal(response.status, 413)
    assert.equal(((await response.json()) as { code: string }).code, 'WORKBENCH_PAYLOAD_TOO_LARGE')
    assert.equal(workbench.cancelled(), true)
  } finally {
    await workbench.request.body?.cancel().catch(() => undefined)
  }
})

test('W7 素材库与取帧分片代理按配置上限提前拒绝无 Content-Length 的流式请求', async () => {
  let upstreamCalled = false
  await withServer(
    (response) => {
      upstreamCalled = true
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end('{}')
    },
    async () => {
      await withEnv('OPTISENSUS_WEB_LIBRARY_JSON_BYTES', '32', async () => {
        const library = streamedRequest(
          '/api/cy/library/ws-1/workbenches/cy/projects/prj-1/library/selection/compare',
          33,
        )
        try {
          const response = await withDeadline(proxyLibraryToBusinessApi(library.request), 800, '素材库超限')
          assert.equal(response.status, 413)
          assert.equal(((await response.json()) as { code: string }).code, 'LIBRARY_PAYLOAD_TOO_LARGE')
          assert.equal(library.cancelled(), true)
        } finally {
          await library.request.body?.cancel().catch(() => undefined)
        }
      })

      await withEnv('OPTISENSUS_WEB_FRAME_JOBS_PART_BYTES', '32', async () => {
        const part = streamedRequest(
          '/api/cy/frame-jobs/ws-1/workbenches/cy/projects/prj-1/frame-jobs/assets/uploads/upl_1/parts/1',
          33,
          'video/mp4',
        )
        try {
          const response = await withDeadline(proxyFrameJobsToBusinessApi(part.request), 800, '取帧分片超限')
          assert.equal(response.status, 413)
          assert.equal(((await response.json()) as { code: string }).code, 'FRAME_JOB_PAYLOAD_TOO_LARGE')
          assert.equal(part.cancelled(), true)
        } finally {
          await part.request.body?.cancel().catch(() => undefined)
        }
      })

      await withEnv('OPTISENSUS_WEB_CANVAS_REQUEST_BYTES', '32', async () => {
        const canvas = streamedRequest('/api/ic/canvas/ws-1/canvases/archive/import', 33, 'application/json')
        try {
          const response = await withDeadline(
            proxyCanvasArchiveToBusinessApi(canvas.request),
            800,
            '画布导入超限',
          )
          assert.equal(response.status, 413)
          assert.equal(((await response.json()) as { code: string }).code, 'CANVAS_ARCHIVE_PAYLOAD_TOO_LARGE')
          assert.equal(canvas.cancelled(), true)
        } finally {
          await canvas.request.body?.cancel().catch(() => undefined)
        }
      })
    },
  )
  assert.equal(upstreamCalled, false)
})

test('W7 BFF 对未结束的超限上游 JSON 响应提前中止并关闭上游连接', async () => {
  let upstreamClosed = false
  await withServer(
    (response) => {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.write(`{"status":"ok","payload":"${'x'.repeat(280 * 1024)}`)
      response.on('close', () => {
        upstreamClosed = true
      })
    },
    async () => {
      const response = await withDeadline(
        proxyToBusinessApi(
          new Request('http://127.0.0.1/api/workbench/workspaces/ws-1/slow', {
            headers: { Cookie: 'better-auth.session_token=synthetic' },
          }),
          'workbench',
        ),
        1000,
        '上游超限响应',
      )
      assert.equal(response.status, 502)
      assert.equal(((await response.json()) as { code: string }).code, 'WORKBENCH_UPSTREAM_RESPONSE_INVALID')
      await waitUntil(() => upstreamClosed, '上游超限响应连接关闭')
    },
  )
})

type JmUploadMetadata = {
  role: string
  fileName: string
  contentType: string
  byteSize: number
}

const jmUploadMetadata: JmUploadMetadata = {
  role: 'person',
  fileName: 'clip.mp4',
  contentType: 'video/mp4',
  byteSize: 2 * 1024 * 1024 * 1024,
}

const jmUploadPath = '/api/workbench/workspaces/ws-1/workbenches/jm/library/lib-1/uploads'

function captureJmUpload(
  metadata: JmUploadMetadata,
  capture: { path: string; contentType: string; body: string },
): (request: IncomingMessage, response: ServerResponse) => void {
  return (request, response) => {
    capture.path = request.url ?? ''
    capture.contentType = request.headers['content-type'] ?? ''
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      capture.body = Buffer.concat(chunks).toString('utf8')
      response.writeHead(201, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          uploadId: 'upl_1',
          status: 'pending',
          byteSize: metadata.byteSize,
          partSizeBytes: 5 * 1024 * 1024,
          partCount: 410,
        }),
      )
    })
  }
}

test('W7 BFF 默认上限完整透传 2GiB JM 上传元数据与 5MiB 分片票据', async () => {
  const capture = { path: '', contentType: '', body: '' }
  await withInspectingServer(captureJmUpload(jmUploadMetadata, capture), async () => {
    const response = await withDeadline(
      proxyToBusinessApi(
        new Request(`http://127.0.0.1${jmUploadPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'http://127.0.0.1',
            'Sec-Fetch-Site': 'same-origin',
          },
          body: JSON.stringify(jmUploadMetadata),
        }),
        'workbench',
      ),
      800,
      '2GiB 元数据透传',
    )
    assert.equal(response.status, 201)
    const ticket = (await response.json()) as {
      byteSize: number
      partSizeBytes: number
      partCount: number
    }
    assert.equal(ticket.byteSize, jmUploadMetadata.byteSize)
    assert.equal(ticket.partSizeBytes, 5 * 1024 * 1024)
    assert.equal(ticket.partCount, 410)
    assert.equal(capture.path, '/v1/workbench/workspaces/ws-1/workbenches/jm/library/lib-1/uploads')
    assert.equal(capture.contentType, 'application/json')
    assert.deepEqual(JSON.parse(capture.body), jmUploadMetadata)
  })
})

test('W7 客户端中止请求会取消上游 fetch 并关闭上游连接', async () => {
  let arrived!: () => void
  const upstreamArrived = new Promise<void>((resolve) => {
    arrived = resolve
  })
  let upstreamClosed = false
  await withServer(
    (response) => {
      arrived()
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.write('{"status":')
      response.on('close', () => {
        upstreamClosed = true
      })
    },
    async () => {
      const controller = new AbortController()
      const pending = proxyToBusinessApi(
        new Request('http://127.0.0.1/api/workbench/workspaces/ws-1/hang', {
          headers: { Cookie: 'better-auth.session_token=synthetic' },
          signal: controller.signal,
        }),
        'workbench',
      )
      await withDeadline(upstreamArrived, 800, '上游收到请求')
      controller.abort()
      const response = await withDeadline(pending, 800, '中止后返回')
      assert.equal(response.status, 503)
      await waitUntil(() => upstreamClosed, '上游连接关闭', 800)
    },
  )
})

test('JM-015 仅编辑草稿的保存与重开允许 1 MiB 快照加信封，仍遵守显式限制', async () => {
  const draft = 'http://127.0.0.1/api/workbench/workspaces/ws/workbenches/jm/projects/p/jm/tasks/t/draft'
  const max = 1024 * 1024
  const blob = '字' + 'a'.repeat(max - Buffer.byteLength(JSON.stringify({ blob: '字' })))
  const payload = { snapshot: { blob }, version: 1, task: 't' }
  const body = JSON.stringify(payload)
  const saved = JSON.stringify({ status: 'ok', draft: payload })
  const post = (url: string, data = body) =>
    proxyToBusinessApi(
      new Request(url, { method: 'POST', body: data, headers: { 'Content-Type': 'application/json' } }),
      'workbench',
    )
  const get = (url: string) => proxyToBusinessApi(new Request(url), 'workbench')
  let visits = 0
  await withInspectingServer(
    (request, response) => {
      visits++
      request.resume()
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(saved)
    },
    async () => {
      const stored = await post(draft)
      assert.equal(stored.status, 200)
      assert.equal(await stored.text(), saved)
      assert.equal(await (await get(draft + '?v=1')).text(), saved)
      assert.equal((await post(draft + '/other')).status, 413)
      assert.equal((await get(draft + '/other')).status, 502)
      const tooLarge = await post(draft, body + ' '.repeat(64 * 1024))
      assert.equal(tooLarge.status, 413)
      assert.equal(((await tooLarge.json()) as { code: string }).code, 'JM_DRAFT_TOO_LARGE')
      await withEnv('OPTISENSUS_WEB_WORKBENCH_REQUEST_BYTES', '1024', async () => {
        assert.equal((await post(draft)).status, 413)
      })
      await withEnv('OPTISENSUS_WEB_WORKBENCH_RESPONSE_BYTES', '1024', async () => {
        assert.equal((await get(draft)).status, 502)
      })
      assert.equal(visits, 4)
    },
  )
})
