import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import type { CanvasMediaSummary } from '../lib/canvas-archive-types.ts'
import { canvasMedia } from '../lib/business-api/ic.ts'
import { project, target } from './business-ic-canvas-offline.mts'

const originalFetch = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = originalFetch
})

const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
const file: CanvasMediaSummary = {
  storageKey: 'private-grid',
  path: 'projects/scene/files/grid.png',
  mimeType: 'image/png',
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}
const url = canvasMedia.previewBase(target.workspaceId, project) + encodeURIComponent('view')
const signal = new AbortController().signal

test('IC-003 归档全景只读取当前同源原件并核对字节摘要', async () => {
  expect(url).toBe('/api/ic/canvas/w%201/canvases/c%2B1/media/preview?version=3&nodeId=view')
  const calls: [string, RequestInit | undefined][] = []
  globalThis.fetch = async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push([path, init])
    return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/png' } })
  }
  const blob = await canvasMedia.archivedImage(url, file, signal)
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes)
  expect(blob.type).toBe('image/png')
  expect(calls).toHaveLength(1)
  expect(calls[0]![0]).toBe(url)
  expect(calls[0]![1]).toMatchObject({
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  })
  expect(calls[0]![1]?.signal).toBe(signal)
})

test('IC-003 归档全景撤权、来源或状态变化时拒绝并取消响应体', async () => {
  for (const [status, type] of [
    [403, 'image/png'],
    [200, 'image/jpeg'],
    [206, 'image/png'],
  ] as const) {
    let canceled = 0
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes)
      },
      cancel() {
        canceled++
      },
    })
    globalThis.fetch = async () => new Response(body, { status, headers: { 'Content-Type': type } })
    await expect(canvasMedia.archivedImage(url, file, signal)).rejects.toThrow('全景图来源已变化')
    expect(canceled).toBe(1)
  }
})

test('IC-003 归档全景长度、摘要或断流不符时不返回内容', async () => {
  const wrong = Uint8Array.from(bytes)
  wrong[wrong.length - 1] = 14
  const responses = [
    () => new Response(bytes.subarray(0, -1), { headers: { 'Content-Type': 'image/png' } }),
    () =>
      new Response(Uint8Array.from([...bytes, 0]), {
        headers: { 'Content-Type': 'image/png' },
      }),
    () => new Response(wrong, { headers: { 'Content-Type': 'image/png' } }),
    () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes.subarray(0, 4))
            controller.error(new Error('断流'))
          },
        }),
        { headers: { 'Content-Type': 'image/png' } },
      ),
  ]
  for (const response of responses) {
    globalThis.fetch = async () => response()
    await expect(canvasMedia.archivedImage(url, file, signal)).rejects.toThrow('全景图内容与存档不一致')
  }
})

test('IC-003 归档全景透传中止信号并保留取消原因', async () => {
  const controller = new AbortController()
  const reason = new Error('已取消读取')
  controller.abort(reason)
  let received: AbortSignal | null | undefined
  globalThis.fetch = async (_input, init) => {
    received = init?.signal
    init?.signal?.throwIfAborted()
    return new Response(bytes, { headers: { 'Content-Type': 'image/png' } })
  }
  await expect(canvasMedia.archivedImage(url, file, controller.signal)).rejects.toBe(reason)
  expect(received).toBe(controller.signal)
})
