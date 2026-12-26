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
