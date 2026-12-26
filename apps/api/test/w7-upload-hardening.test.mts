import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test } from 'node:test'
import { putUploadPart, uploadMediaVersion } from '../src/imports-upload.ts'
import type { PlatformAssetsClient, PlatformCaller, PlatformUpload } from '../src/platform-assets.client.ts'

type PartPut = { readonly partNumber: number; readonly byteSize: number }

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

async function withServer<T>(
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
  try {
    return await run(`http://127.0.0.1:${address.port}`)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const CALLER: PlatformCaller = { ownerNamespace: 'ns-synthetic', actorId: 'user-synthetic' }
const SHA = 'a'.repeat(64)

function uploadFor(input: {
  readonly grantUrl: string
  readonly byteSize: number
  readonly partSizeBytes: number
  readonly partCount?: number
  readonly fileName?: string
  readonly contentType?: string
}): PlatformUpload {
  return {
    uploadId: 'upl_synthetic',
    status: 'pending',
    fileName: input.fileName ?? 'synthetic.mp4',
    contentType: input.contentType ?? 'video/mp4',
    byteSize: input.byteSize,
    retentionClass: 'original',
    partSizeBytes: input.partSizeBytes,
    partCount: input.partCount ?? Math.ceil(input.byteSize / input.partSizeBytes),
    uploadedParts: [],
    expiresAt: '2026-12-25T00:00:00.000Z',
    graceUntil: '2026-12-25T00:00:00.000Z',
    uploadGrant: {
      url: input.grantUrl,
      method: 'PUT',
      expiresAt: '2026-12-25T00:00:00.000Z',
    },
  }
}

function fakePlatform(
  upload: PlatformUpload,
  events: { completeCalls: number; completedByteSize?: number | undefined },
): Pick<PlatformAssetsClient, 'createUpload' | 'completeUpload'> {
  return {
    async createUpload() {
      return upload
    },
    async completeUpload(_caller, _uploadId, input) {
      events.completeCalls += 1
      events.completedByteSize = input.byteSize
      return {
        deduplicated: false,
        version: {
          versionId: 'ver_synthetic',
          status: 'ready',
          sha256: SHA,
          byteSize: input.byteSize,
          contentType: upload.contentType,
          fileName: upload.fileName,
          retentionClass: 'original',
          createdAt: '2026-12-25T00:00:00.000Z',
          graceUntil: '2026-12-25T00:00:00.000Z',
          retentionUntil: '2026-12-25T00:00:00.000Z',
        },
      }
    },
  }
}

test('W7 媒体版本上传拒绝声明大小与实际数据不一致且不完成声明', async () => {
  const cases = [
    { label: '数据短于声明', declared: 8, data: Buffer.from('abc') },
    { label: '数据长于声明', declared: 4, data: Buffer.from('abcdefgh') },
  ]
  for (const item of cases) {
    const events = { completeCalls: 0, completedByteSize: undefined as number | undefined }
    const upload = uploadFor({
      grantUrl: 'http://127.0.0.1:1/never',
      byteSize: item.declared,
      partSizeBytes: 4,
    })
    const platform = fakePlatform(upload, events)
    let uploadedParts = 0
    await assert.rejects(
      uploadMediaVersion(
        platform,
        CALLER,
        {
          name: upload.fileName,
          mimeType: upload.contentType,
          bytes: item.declared,
          sha256: SHA,
          data: item.data,
        },
        async () => {
          uploadedParts += 1
          return true
        },
      ),
      { code: 'PLATFORM_RESPONSE_INVALID' },
      item.label,
    )
    assert.equal(uploadedParts, 0, item.label)
    assert.equal(events.completeCalls, 0, item.label)
  }
})

test('W7 媒体版本上传核对每片长度与上传总数后才声明完成', async () => {
  const data = Buffer.from('0123456789')
  const upload = uploadFor({ grantUrl: 'http://127.0.0.1:1/never', byteSize: data.length, partSizeBytes: 4 })
  const events = { completeCalls: 0, completedByteSize: undefined as number | undefined }
  const platform = fakePlatform(upload, events)
  const puts: PartPut[] = []
  const result = await uploadMediaVersion(
    platform,
    CALLER,
    { name: upload.fileName, mimeType: upload.contentType, bytes: data.length, sha256: SHA, data },
    async (_url, bytes) => {
      puts.push({ partNumber: puts.length + 1, byteSize: bytes.length })
      return true
    },
  )
  assert.deepEqual(puts, [
    { partNumber: 1, byteSize: 4 },
    { partNumber: 2, byteSize: 4 },
    { partNumber: 3, byteSize: 2 },
  ])
  assert.equal(events.completeCalls, 1)
  assert.equal(events.completedByteSize, 10)
  assert.equal(result.platformVersionId, 'ver_synthetic')

  const mismatchUpload = uploadFor({
    grantUrl: 'http://127.0.0.1:1/never',
    byteSize: data.length,
    partSizeBytes: 4,
    partCount: 2,
  })
  const mismatchEvents = { completeCalls: 0, completedByteSize: undefined as number | undefined }
  await assert.rejects(
    uploadMediaVersion(
      fakePlatform(mismatchUpload, mismatchEvents),
      CALLER,
      { name: upload.fileName, mimeType: upload.contentType, bytes: data.length, sha256: SHA, data },
      async () => true,
    ),
    { code: 'PLATFORM_RESPONSE_INVALID' },
  )
  assert.equal(mismatchEvents.completeCalls, 0)
})

test('W7 普通分片写入会流式丢弃超大且未结束的上游响应并成功返回', async () => {
  let upstreamClosed = false
  let uploadedBytes = 0
  await withServer(
    (request, response) => {
      request.on('data', (chunk: Buffer) => {
        uploadedBytes += chunk.length
      })
      request.on('end', () => {
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.write(`{"status":"ok","padding":"${'x'.repeat(128 * 1024)}`)
        response.on('close', () => {
          upstreamClosed = true
        })
      })
    },
    async (baseUrl) => {
      const ok = await withDeadline(
        putUploadPart(`${baseUrl}/upload`, Buffer.from('synthetic-part'), 'video/mp4'),
        1000,
        '分片上传响应',
      )
      assert.equal(ok, true)
      assert.equal(uploadedBytes, 'synthetic-part'.length)
      await waitUntil(() => upstreamClosed, '上游上传响应连接关闭')
    },
  )
})

test('W7 上传分片在超过 16MiB 的正常大文件路径中按平台分片大小完整传输', async () => {
  const total = 17 * 1024 * 1024
  const data = Buffer.alloc(total, 0x5a)
  const partSizeBytes = 5 * 1024 * 1024
  const seen: number[] = []
  const upload = uploadFor({
    grantUrl: 'http://127.0.0.1:1/never',
    byteSize: total,
    partSizeBytes,
  })
  const events = { completeCalls: 0, completedByteSize: undefined as number | undefined }
  await uploadMediaVersion(
    fakePlatform(upload, events),
    CALLER,
    { name: upload.fileName, mimeType: upload.contentType, bytes: total, sha256: SHA, data },
    async (_url, bytes) => {
      seen.push(bytes.length)
      return true
    },
  )
  assert.deepEqual(seen, [partSizeBytes, partSizeBytes, partSizeBytes, 2 * 1024 * 1024])
  assert.equal(
    seen.reduce((sum, value) => sum + value, 0),
    total,
  )
  assert.equal(events.completeCalls, 1)
  assert.equal(events.completedByteSize, total)
})
