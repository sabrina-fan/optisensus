import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import Fastify from 'fastify'
import { registerApiBodyParsers } from '../src/request-body-parser.ts'
import { resolveApiUploadLimits } from '../src/upload-limits.ts'

function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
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

type BodyHandler = (body: Buffer) => unknown

async function withFastify<T>(
  limits: ReturnType<typeof resolveApiUploadLimits>,
  run: (baseUrl: string) => Promise<T>,
  handle?: BodyHandler,
): Promise<T> {
  const fastify = Fastify({ logger: false })
  registerApiBodyParsers(fastify, limits)
  fastify.put('/v1/workbench/workspaces/:workspaceId/*', async () => ({ ok: true }))
  fastify.post('/v1/workbench/workspaces/:workspaceId/*', async (request) => {
    if (handle) return handle(request.body as Buffer)
    return {
      kind: request.body instanceof Buffer ? 'buffer' : typeof request.body,
      size: request.body instanceof Buffer ? request.body.byteLength : undefined,
    }
  })
  await fastify.listen({ host: '127.0.0.1', port: 0 })
  const address = fastify.server.address()
  assert.ok(address && typeof address === 'object')
  try {
    return await run(`http://127.0.0.1:${address.port}`)
  } finally {
    fastify.server.closeAllConnections()
    await fastify.close()
  }
}

function streamingRequest(
  baseUrl: string,
  path: string,
  contentType: string,
  size: number,
  method = 'POST',
): Promise<Response> {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(size).fill(0x61))
    },
  })
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': contentType },
    body,
    duplex: 'half',
  } as RequestInit)
}

function postPdf(baseUrl: string, bytes: Uint8Array<ArrayBuffer>): Promise<Response> {
  return fetch(`${baseUrl}${ordinaryPath}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: bytes,
  })
}

async function pdfStatus(baseUrl: string, bytes: Uint8Array<ArrayBuffer>): Promise<number> {
  const response = await postPdf(baseUrl, bytes)
  await response.arrayBuffer()
  return response.status
}

async function waitUntil(check: () => Promise<boolean>, label: string, ms = 1000): Promise<void> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`等待超时：${label}`)
}

function abortingPost(baseUrl: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const url = new URL(`${baseUrl}${ordinaryPath}`)
  return new Promise<void>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve()
    }
    const request = httpRequest(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: { 'Content-Type': contentType },
      },
      (response) => {
        response.resume()
        finish()
      },
    )
    request.on('error', finish)
    request.on('close', finish)
    request.write(bytes)
    setTimeout(() => {
      request.destroy()
      finish()
    }, 30)
  })
}

const archivePath = '/v1/workbench/workspaces/ws-1/workbenches/ic/canvases/archive/import'
const ordinaryPath = '/v1/workbench/workspaces/ws-1/workbenches/ic/projects/p-1/deliveries'

test('W7 API JSON 解析器对无 Content-Length 的超限流提前拒绝且普通 JSON 严格有界', async () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_JSON_BODY_BYTES: '32',
    OPTISENSUS_API_ARCHIVE_BODY_BYTES: '3',
  })
  await withFastify(limits, async (baseUrl) => {
    const over = await withDeadline(
      streamingRequest(baseUrl, ordinaryPath, 'application/json', 33),
      1000,
      '普通 JSON 超限',
    )
    assert.equal(over.status, 413)
    const ok = await fetch(`${baseUrl}${ordinaryPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true }),
    })
    assert.equal(ok.status, 200)

    const archiveOver = await withDeadline(
      streamingRequest(baseUrl, archivePath, 'application/json', 64 * 1024 + 5),
      1000,
      '归档 JSON 超限',
    )
    assert.equal(archiveOver.status, 413)

    const poisoned = await fetch(`${baseUrl}${ordinaryPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"__proto__":{"polluted":true}}',
    })
    assert.equal(poisoned.status, 400)
  })
})

test('W7 API 媒体原始请求体按配置上限拒绝无 Content-Length 的超限流', async () => {
  const limits = resolveApiUploadLimits({ OPTISENSUS_API_PDF_BODY_BYTES: '32' })
  await withFastify(limits, async (baseUrl) => {
    const over = await withDeadline(
      streamingRequest(baseUrl, ordinaryPath, 'application/pdf', 33),
      1000,
      'PDF 超限',
    )
    assert.equal(over.status, 413)
    const ok = await fetch(`${baseUrl}${ordinaryPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: new Uint8Array(32).fill(0x25),
    })
    assert.equal(ok.status, 200)
  })
})

test('W7 API 原始大请求受总在途字节限制并在正常响应后释放', async () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_PDF_BODY_BYTES: '64',
    OPTISENSUS_API_RAW_BODY_CONCURRENCY: '2',
    OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES: '52',
  })
  const entered = deferred()
  const release = deferred()
  await withFastify(
    limits,
    async (baseUrl) => {
      const first = postPdf(baseUrl, new Uint8Array(40).fill(1))
      await withDeadline(entered.promise, 800, '首个原始请求进入处理')
      const busy = await withDeadline(pdfStatus(baseUrl, new Uint8Array(13).fill(2)), 800, '总在途字节超限')
      assert.equal(busy, 503)
      release.resolve()
      assert.equal((await withDeadline(first, 800, '首个原始请求完成')).status, 200)
      await waitUntil(
        async () => (await pdfStatus(baseUrl, new Uint8Array(13).fill(3))) === 200,
        '响应后释放预留',
      )
    },
    async (body) => {
      if (body[0] === 1) {
        entered.resolve()
        await release.promise
      }
      return { size: body.byteLength }
    },
  )
})

test('W7 API 原始大请求并发上限在校验异常后释放', async () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_PDF_BODY_BYTES: '64',
    OPTISENSUS_API_RAW_BODY_CONCURRENCY: '1',
    OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES: '128',
  })
  const entered = deferred()
  const release = deferred()
  await withFastify(
    limits,
    async (baseUrl) => {
      const first = postPdf(baseUrl, new Uint8Array(4).fill(1))
      await withDeadline(entered.promise, 800, '首个原始请求进入处理')
      assert.equal(await withDeadline(pdfStatus(baseUrl, new Uint8Array(4).fill(9)), 800, '并发超限'), 503)
      release.resolve()
      assert.equal((await withDeadline(first, 800, '首个原始请求完成')).status, 200)
      await waitUntil(async () => (await pdfStatus(baseUrl, new Uint8Array(4).fill(3))) === 200, '并发释放')
      const invalid = await postPdf(baseUrl, new Uint8Array(8).fill(2))
      assert.equal(invalid.status, 422)
      await invalid.arrayBuffer()
      await waitUntil(
        async () => (await pdfStatus(baseUrl, new Uint8Array(8).fill(4))) === 200,
        '校验异常释放',
      )
      const oversized = await withDeadline(
        streamingRequest(baseUrl, ordinaryPath, 'application/pdf', 65),
        800,
        '解析超限',
      )
      assert.equal(oversized.status, 413)
      await waitUntil(
        async () => (await pdfStatus(baseUrl, new Uint8Array(8).fill(5))) === 200,
        '解析异常释放',
      )
    },
    async (body) => {
      if (body[0] === 1) {
        entered.resolve()
        await release.promise
      } else if (body[0] === 2) {
        const error = new Error('合成校验失败') as Error & { statusCode: number; code: string }
        error.statusCode = 422
        error.code = 'SYNTHETIC_INVALID'
        throw error
      }
      return { size: body.byteLength }
    },
  )
})

test('W7 API 原始大请求断流后释放在途内存与并发占用', async () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_PDF_BODY_BYTES: '32',
    OPTISENSUS_API_RAW_BODY_CONCURRENCY: '1',
    OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES: '20',
  })
  await withFastify(limits, async (baseUrl) => {
    await abortingPost(baseUrl, new Uint8Array(10).fill(0x61), 'application/pdf')
    await waitUntil(async () => (await pdfStatus(baseUrl, new Uint8Array(20).fill(0x62))) === 200, '断流释放')
  })
})

test('W7 JSON 传输中断不抛出未捕获异常，下一笔请求仍正常受理', async () => {
  await withFastify(resolveApiUploadLimits({}), async (baseUrl) => {
    await abortingPost(baseUrl, Buffer.from('{"partial":'), 'application/json')
    const response = await fetch(baseUrl + ordinaryPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true }),
    })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { kind: 'object' })
  })
})

test('W7 JSON 上游流在收到部分正文后发出无参数 aborted，返回 400 且不进业务处理', async () => {
  const fastify = Fastify({ logger: false })
  registerApiBodyParsers(fastify, resolveApiUploadLimits({}))
  let handled = false
  fastify.addHook('preParsing', async () => {
    const stream = new PassThrough()
    setImmediate(() => {
      stream.write('{"partial":')
      stream.emit('aborted')
      stream.destroy()
    })
    return stream
  })
  fastify.post('/synthetic', async () => {
    handled = true
    return { ok: true }
  })
  try {
    const response = await withDeadline(
      fastify.inject({ method: 'POST', url: '/synthetic', payload: { partial: 'input' } }),
      1200,
      '流中断响应',
    )
    assert.equal(response.statusCode, 400)
    assert.equal(handled, false)
  } finally {
    await fastify.close()
  }
})

test('JM-015 API 草稿超限流保留业务错误且遵守显式 JSON 限制', async () => {
  const limits = resolveApiUploadLimits({ OPTISENSUS_API_JSON_BODY_BYTES: '1024' })
  const path = '/v1/workbench/workspaces/w/workbenches/jm/projects/p/jm/tasks/t/draft'
  await withFastify(limits, async (baseUrl) => {
    const response = await withDeadline(
      streamingRequest(baseUrl, path + '?v=1', 'application/json', 1025),
      1500,
      '草稿上限',
    )
    assert.equal(response.status, 413)
    assert.equal(((await response.json()) as { code: string }).code, 'JM_DRAFT_TOO_LARGE')
  })
})

test('W7 定长 JSON 和媒体超限时客户端能读完 413，后续上传仍可用', async () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_PDF_BODY_BYTES: '32',
    OPTISENSUS_API_RAW_BODY_CONCURRENCY: '1',
  })
  await withFastify(limits, async (baseUrl) => {
    const body = new Uint8Array(4 * 1024 * 1024)
    for (const contentType of ['application/json', 'application/pdf']) {
      for (let i = 0; i < 8; i++) {
        const response = await fetch(baseUrl + ordinaryPath, {
          method: 'POST',
          headers: { 'Content-Type': contentType },
          body,
          signal: AbortSignal.timeout(2000),
        })
        assert.equal(response.status, 413)
        assert.equal(((await response.json()) as { code: string }).code, 'FST_ERR_CTP_BODY_TOO_LARGE')
      }
    }
    assert.equal(await pdfStatus(baseUrl, new Uint8Array(32)), 200)
  })
})

test('W7 分块媒体在写入途中超限仍返回 413 并释放已占用的额度', async () => {
  const limits = resolveApiUploadLimits({
    OPTISENSUS_API_PDF_BODY_BYTES: '65536',
    OPTISENSUS_API_RAW_BODY_INFLIGHT_BYTES: '65536',
    OPTISENSUS_API_RAW_BODY_CONCURRENCY: '1',
  })
  await withFastify(limits, async (baseUrl) => {
    const chunk = new Uint8Array(65536)
    for (let i = 0; i < 8; i++) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let n = 0; n < 64; n++) controller.enqueue(chunk)
          controller.close()
        },
      })
      const response = await fetch(baseUrl + ordinaryPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body,
        duplex: 'half',
        signal: AbortSignal.timeout(2000),
      } as RequestInit)
      assert.equal(response.status, 413)
      assert.equal(((await response.json()) as { code: string }).code, 'FST_ERR_CTP_BODY_TOO_LARGE')
      assert.equal(await pdfStatus(baseUrl, chunk), 200)
    }
  })
})

test('IC-DIR-SHOT 仅 IC 画布文档 PUT 扩容，分块上传和显式 JSON 限制仍生效', async () => {
  const path = '/v1/workbench/workspaces/ws-1/workbenches/ic/canvases/prj_1/document'
  const headers = { 'Content-Type': 'application/json' }
  await withFastify(resolveApiUploadLimits({}), async (base) => {
    const body = '{}' + ' '.repeat(1024 * 1024 - 1)
    const put = { method: 'PUT', headers, body }
    assert.equal((await fetch(base + path + '?v=1', put)).status, 200)
    assert.equal((await fetch(base + path, { method: 'POST', headers, body })).status, 413)
    for (const other of [path.replace('/ic/', '/cy/'), path + '/extra', ordinaryPath]) {
      assert.equal((await fetch(base + other, put)).status, 413)
    }
    const stream = streamingRequest(base, path, 'application/json', 4 * 1024 * 1024 - 32 * 1024 + 1, 'PUT')
    assert.equal((await withDeadline(stream, 2000, '画布分块上传')).status, 413)
  })
  await withFastify(resolveApiUploadLimits({ OPTISENSUS_API_JSON_BODY_BYTES: '32' }), async (base) => {
    const put = (size: number) => fetch(base + path, { method: 'PUT', headers, body: '{}'.padEnd(size) })
    assert.equal((await put(32)).status, 200)
    assert.equal((await put(33)).status, 413)
  })
})
