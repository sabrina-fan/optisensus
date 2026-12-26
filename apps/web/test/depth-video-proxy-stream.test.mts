import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test } from 'node:test'
import { proxyDepthVideoToBusinessApi } from '../lib/depth-video-proxy.ts'
import { jsonRequest } from './support/route-upstream.mts'

const PATH = '/api/depth-video/ws-1/ic/prj-1/job-1'
const SHA = 'a'.repeat(64)

type Seen = {
  url: string | undefined
  cookie: string | undefined
  authorization: string | undefined
  accept: string | undefined
}

async function withServer(
  handler: (request: IncomingMessage, response: ServerResponse, onClosed: (value: boolean) => void) => void,
  run: (baseUrl: string, wasClosed: () => boolean) => Promise<void>,
): Promise<void> {
  let closed = false
  const server = createServer((request, response) => {
    response.on('close', () => {
      if (!response.writableFinished) closed = true
    })
    request.on('aborted', () => {
      closed = true
    })
    handler(request, response, (value) => {
      closed = value
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const previous = process.env.OPTISENSUS_API_BASE_URL
  process.env.OPTISENSUS_API_BASE_URL = `http://127.0.0.1:${address.port}`
  try {
    await run(process.env.OPTISENSUS_API_BASE_URL, () => closed)
  } finally {
    if (previous === undefined) delete process.env.OPTISENSUS_API_BASE_URL
    else process.env.OPTISENSUS_API_BASE_URL = previous
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

function videoHeaders(
  byteLength: number,
  overrides: Record<string, string | undefined> = {},
): Record<string, string> {
  const base: Record<string, string | undefined> = {
    'Content-Type': 'video/x-msvideo',
    'Content-Disposition': 'attachment; filename="depth-job-1.avi"',
    'Content-Length': String(byteLength),
    'X-Depth-Frames': '2',
    'X-Depth-Interval-Ms': '100',
    'X-Depth-Sha256': SHA,
    'X-Depth-Timebase-Numerator': '1',
    'X-Depth-Timebase-Denominator': '10',
    ...overrides,
  }
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

function seenOf(request: IncomingMessage): Seen {
  return {
    url: request.url,
    cookie: typeof request.headers.cookie === 'string' ? request.headers.cookie : undefined,
    authorization:
      typeof request.headers.authorization === 'string' ? request.headers.authorization : undefined,
    accept: typeof request.headers.accept === 'string' ? request.headers.accept : undefined,
  }
}

async function waitUntil(predicate: () => boolean, label: string, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`等待超时：${label}`)
}

function assertVideoHeaders(response: Response, length: number): void {
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'video/x-msvideo')
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="depth-job-1.avi"')
  assert.equal(response.headers.get('content-length'), String(length))
  assert.equal(response.headers.get('x-depth-bytes'), String(length))
  assert.equal(response.headers.get('x-depth-frames'), '2')
  assert.equal(response.headers.get('x-depth-interval-ms'), '100')
  assert.equal(response.headers.get('x-depth-sha256'), SHA)
  assert.equal(response.headers.get('x-depth-timebase-numerator'), '1')
  assert.equal(response.headers.get('x-depth-timebase-denominator'), '10')
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('access-control-allow-origin'), null)
  assert.equal(response.headers.get('set-cookie'), null)
}

async function readRemaining(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  first: Uint8Array,
): Promise<Buffer> {
  const chunks = [Buffer.from(first)]
  for (;;) {
    const next = await reader.read()
    if (next.done) break
    chunks.push(Buffer.from(next.value))
  }
  return Buffer.concat(chunks)
}

test('深度视频 BFF 在收到上游首块后即返回响应并流式透传完整内容与安全头', async () => {
  const video = Buffer.from('RIFFXXXXWEBPLAYVIDEO-STREAM')
  let seen: Seen | undefined
  let release!: () => void
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await withServer(
    (request, response) => {
      seen = seenOf(request)
      response.writeHead(200, videoHeaders(video.length, { 'X-Depth-Bytes': '999' }))
      response.write(video.subarray(0, 8))
      void released.then(() => {
        response.end(video.subarray(8))
      })
    },
    async () => {
      const response = await proxyDepthVideoToBusinessApi(
        jsonRequest(PATH, {
          headers: {
            Cookie: 'better-auth.session_token=synthetic',
            Authorization: 'Bearer should-not-forward',
            Accept: 'text/plain',
          },
        }),
      )
      assertVideoHeaders(response, video.length)
      const reader = response.body?.getReader()
      assert.ok(reader)
      const first = await reader.read()
      assert.equal(first.done, false)
      assert.deepEqual(Buffer.from(first.value!), video.subarray(0, 8))
      release()
      assert.deepEqual(await readRemaining(reader, first.value!), video)
    },
  )
  assert.equal(
    seen?.url,
    '/v1/workbench/workspaces/ws-1/workbenches/ic/projects/prj-1/depth-jobs/job-1/video',
  )
  assert.equal(seen?.cookie, 'better-auth.session_token=synthetic')
  assert.equal(seen?.accept, 'video/x-msvideo')
  assert.equal(seen?.authorization, undefined)
})

test('深度视频 BFF 客户端取消流时中止上游请求并释放读取器', async () => {
  const video = Buffer.alloc(64, 7)
  let seen: Seen | undefined
  let upstreamClosed = false
  await withServer(
    (request, response) => {
      seen = seenOf(request)
      response.writeHead(200, videoHeaders(video.length))
      response.write(video.subarray(0, 16))
    },
    async (_baseUrl, wasClosed) => {
      const response = await proxyDepthVideoToBusinessApi(jsonRequest(PATH))
      assert.equal(response.status, 200)
      const reader = response.body?.getReader()
      assert.ok(reader)
      const first = await reader.read()
      assert.equal(first.done, false)
      assert.equal(first.value?.byteLength, 16)
      await reader.cancel()
      await waitUntil(() => wasClosed() || upstreamClosed, '上游连接关闭')
      assert.equal(wasClosed(), true)
      upstreamClosed = true
    },
  )
  assert.ok(seen)
})

test('深度视频 BFF 拒绝缺少必填响应头或时基不完整的上游响应且不泄露流', async () => {
  const video = Buffer.from('RIFF-invalid')
  const cases: [string, Record<string, string | undefined>][] = [
    ['缺少 Content-Disposition', { 'Content-Disposition': undefined }],
    ['缺少 Content-Length', { 'Content-Length': undefined }],
    ['缺少帧数', { 'X-Depth-Frames': undefined }],
    ['摘要非法', { 'X-Depth-Sha256': 'zz' }],
    ['时基仅一半', { 'X-Depth-Timebase-Denominator': undefined }],
    ['不接受近似类型', { 'Content-Type': 'video/x-msvideo-extra' }],
    ['超限', { 'Content-Length': '999999999' }],
    ['片段冒充整片', { 'Content-Range': 'bytes 0-11/24' }],
    ['类型不符', { 'Content-Type': 'text/plain' }],
  ]
  for (const [label, overrides] of cases) {
    await withServer(
      (request, response) => {
        seenOf(request)
        response.writeHead(200, videoHeaders(video.length, overrides))
        response.end(video)
      },
      async () => {
        const response = await proxyDepthVideoToBusinessApi(jsonRequest(PATH))
        assert.equal(response.status, 502, label)
        assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8', label)
        assert.deepEqual(await response.json(), {
          code: 'DEPTH_VIDEO_RESPONSE_INVALID',
          message: '深度视频响应异常，请稍后重试',
        })
        assert.equal(response.headers.get('cache-control'), 'no-store', label)
      },
    )
  }
})

test('深度视频 BFF 上游中途断流时向消费者传播错误并结束响应', async () => {
  const video = Buffer.alloc(64, 3)
  await withServer(
    (request, response) => {
      seenOf(request)
      response.writeHead(200, videoHeaders(video.length))
      response.write(video.subarray(0, 16))
      setTimeout(() => response.destroy(), 10)
    },
    async () => {
      const response = await proxyDepthVideoToBusinessApi(jsonRequest(PATH))
      assert.equal(response.status, 200)
      const reader = response.body?.getReader()
      assert.ok(reader)
      let failed = false
      for (;;) {
        try {
          const next = await reader.read()
          if (next.done) break
        } catch {
          failed = true
          break
        }
      }
      assert.equal(failed, true)
    },
  )
})

test('IC-016 完整下载不把上游 206 片段当成可校验的整片', async () => {
  const fragment = Buffer.from('RIFF')
  await withServer(
    (_request, response) => {
      response.writeHead(206, videoHeaders(fragment.length))
      response.end(fragment)
    },
    async () => {
      const response = await proxyDepthVideoToBusinessApi(jsonRequest(PATH))
      assert.equal(response.status, 502)
      assert.equal(response.headers.get('x-depth-bytes'), null)
      const payload: unknown = await response.json()
      assert.ok(payload && typeof payload === 'object' && 'code' in payload)
      assert.equal(payload.code, 'DEPTH_VIDEO_RESPONSE_INVALID')
    },
  )
})
