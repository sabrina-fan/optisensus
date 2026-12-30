import { expect, test } from '@playwright/test'
import { canvasMedia } from '../lib/business-api/ic.ts'

const originalFetch = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = originalFetch
})

test('IC-002 分组下载保留每份素材的字节和扩展名，剩余额度可恰好用完', async () => {
  const samples = [
    ['image/jpeg; charset=binary', 'jpg', [255, 216, 0, 255, 217]],
    ['audio/x-wav', 'wav', [82, 73, 70, 70]],
    ['video/mp4', 'mp4', [0, 0, 0, 16, 102, 116, 121, 112]],
  ] as const
  let left = 17
  for (const [type, ext, bytes] of samples) {
    const url = 'blob:synthetic/' + ext
    globalThis.fetch = async (input, init) => {
      expect(input).toBe(url)
      expect(init).toMatchObject({ cache: 'no-store', redirect: 'error' })
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': type } })
    }
    const entry = await canvasMedia.downloadEntry(url, left)
    expect(entry.ext).toBe(ext)
    expect([...entry.data]).toEqual(bytes)
    left -= entry.data.length
  }
  expect(left).toBe(0)
})

test('IC-002 非素材或无权读取时不消费响应体，空素材也不能入包', async () => {
  for (const [status, type] of [
    [403, 'image/png'],
    [200, 'text/html'],
  ] as const) {
    const response = new Response('denied', { status, headers: { 'Content-Type': type } })
    globalThis.fetch = async () => response
    await expect(canvasMedia.downloadEntry('/denied', 64 * 1024 * 1024)).rejects.toThrow(
      '素材不可读，请检查权限',
    )
    expect(response.bodyUsed).toBe(false)
  }
  globalThis.fetch = async () => new Response(null, { headers: { 'Content-Type': 'image/png' } })
  await expect(canvasMedia.downloadEntry('/empty', 10)).rejects.toThrow('素材读取失败或整组超过 64 MiB')
})

test('IC-002 分块读取超过分组剩余额度时取消流，不重试', async () => {
  let requests = 0
  let cancelled = 0
  globalThis.fetch = async () => {
    requests++
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(137, 80))
        controller.enqueue(Uint8Array.of(78, 71))
      },
      cancel() {
        cancelled++
      },
    })
    return new Response(stream, { headers: { 'Content-Type': 'image/png' } })
  }
  await expect(canvasMedia.downloadEntry('/too-large', 3)).rejects.toThrow('素材读取失败或整组超过 64 MiB')
  expect(cancelled).toBe(1)
  expect(requests).toBe(1)
})
