import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { fetchDepthVideo } from '../lib/depth-client.ts'

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function aviBytes(payload: string): Uint8Array {
  const body = Buffer.from(payload, 'utf8')
  const header = Buffer.alloc(12)
  header.write('RIFF', 0, 'ascii')
  header.writeUInt32LE(4 + body.length, 4)
  header.write('AVI ', 8, 'ascii')
  return new Uint8Array(Buffer.concat([header, body]))
}

function depthHeaders(bytes: Uint8Array, overrides: Record<string, string | undefined> = {}): Headers {
  const values: Record<string, string | undefined> = {
    'Content-Type': 'video/x-msvideo',
    'Content-Disposition': 'attachment; filename="depth-job-1.avi"',
    'Content-Length': String(bytes.byteLength),
    'X-Depth-Frames': '2',
    'X-Depth-Interval-Ms': '100',
    'X-Depth-Sha256': sha256Hex(bytes),
    ...overrides,
  }
  const headers = new Headers()
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) headers.set(name, value)
  }
  return headers
}

function mockFetch(
  headers: Headers,
  chunks: readonly Uint8Array[],
  state: { cancelled: boolean },
  keepOpen = false,
): () => void {
  const original = globalThis.fetch
  globalThis.fetch = async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        if (!keepOpen) controller.close()
      },
      cancel() {
        state.cancelled = true
      },
    })
    return new Response(body, { status: 200, headers })
  }
  return () => {
    globalThis.fetch = original
  }
}

test('W7 深度客户端流式读取 AVI 并校验声明长度与摘要', async () => {
  const bytes = aviBytes('synthetic-depth-video')
  const state = { cancelled: false }
  const restore = mockFetch(depthHeaders(bytes), [bytes.subarray(0, 8), bytes.subarray(8)], state)
  try {
    const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.deepEqual([...result.value.bytes], [...bytes])
    assert.equal(result.value.sha256, sha256Hex(bytes))
    assert.equal(result.value.blob.size, bytes.byteLength)
  } finally {
    restore()
  }
})

test('W7 深度客户端拒绝摘要或长度不符并取消响应流', async () => {
  const bytes = aviBytes('synthetic-depth-video')
  const badSha = { cancelled: false }
  const restoreSha = mockFetch(depthHeaders(bytes, { 'X-Depth-Sha256': 'b'.repeat(64) }), [bytes], badSha)
  try {
    const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.error.code, 'DEPTH_VIDEO_RESPONSE_INVALID')
  } finally {
    restoreSha()
  }

  const badLength = { cancelled: false }
  const restoreLength = mockFetch(
    depthHeaders(bytes, { 'Content-Length': String(bytes.byteLength + 4) }),
    [bytes],
    badLength,
  )
  try {
    const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.error.code, 'DEPTH_VIDEO_RESPONSE_INVALID')
  } finally {
    restoreLength()
  }

  const oversize = { cancelled: false }
  const big = new Uint8Array(64 * 1024 * 1024 + 64 * 1024 + 1)
  big.set(aviBytes('synthetic'))
  const restoreOversize = mockFetch(depthHeaders(big), [big], oversize)
  try {
    const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.error.code, 'DEPTH_VIDEO_RESPONSE_INVALID')
    assert.equal(oversize.cancelled, true)
  } finally {
    restoreOversize()
  }
})

test('IC-016 分块传输使用 BFF 核验的字节数，完整读取后校验 AVI 和摘要', async () => {
  const bytes = aviBytes('chunked-depth')
  const headers = depthHeaders(bytes, {
    'Content-Length': undefined,
    'X-Depth-Bytes': String(bytes.length),
  })
  const restore = mockFetch(headers, [bytes.subarray(0, 3), bytes.subarray(3)], { cancelled: false })
  try {
    const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
    assert.ok(result.ok)
    assert.deepEqual(result.value.bytes, bytes)
  } finally {
    restore()
  }
})

test('IC-016 客户端拒绝缺失、冲突或无效的长度，以及截断、超量、类型或摘要错误的分块响应', async () => {
  const bytes = aviBytes('bounded-depth')
  const size = String(bytes.length)
  const chunked = { 'Content-Length': undefined, 'X-Depth-Bytes': size }
  const cases: [string, Record<string, string | undefined>, boolean][] = [
    ['无长度', { 'Content-Length': undefined }, false],
    ['长度冲突', { 'X-Depth-Bytes': String(bytes.length + 1) }, false],
    ['非法长度', { 'X-Depth-Bytes': 'NaN' }, false],
    ['声明超限', { ...chunked, 'X-Depth-Bytes': '999999999' }, false],
    ['实际超量', { ...chunked, 'X-Depth-Bytes': '5' }, true],
    ['截断', { ...chunked, 'X-Depth-Bytes': String(bytes.length + 1) }, false],
    ['错误类型', { ...chunked, 'Content-Type': 'video/x-msvideo-extra' }, false],
    ['摘要不符', { ...chunked, 'X-Depth-Sha256': 'a'.repeat(64) }, false],
    ['部分内容', { ...chunked, 'Content-Range': 'bytes 0-4/20' }, false],
  ]
  for (const [label, overrides, keepOpen] of cases) {
    const state = { cancelled: false }
    const restore = mockFetch(depthHeaders(bytes, overrides), [bytes], state, keepOpen)
    try {
      const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
      assert.ok(!result.ok, label)
      assert.equal(result.error.code, 'DEPTH_VIDEO_RESPONSE_INVALID', label)
      if (keepOpen) assert.equal(state.cancelled, true)
    } finally {
      restore()
    }
  }
})

test('IC-016 分块响应即使长度和摘要正确，也必须包含 AVI 文件头', async () => {
  const bytes = aviBytes('wrong-container')
  bytes[8] = 0
  const headers = depthHeaders(bytes, {
    'Content-Length': undefined,
    'X-Depth-Bytes': String(bytes.length),
  })
  const restore = mockFetch(headers, [bytes], { cancelled: false })
  try {
    const result = await fetchDepthVideo('ws-1', 'ic', 'prj-1', 'job-1')
    assert.ok(!result.ok)
    assert.equal(result.error.code, 'DEPTH_VIDEO_RESPONSE_INVALID')
  } finally {
    restore()
  }
})
