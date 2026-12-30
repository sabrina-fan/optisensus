import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import type { CanvasNode, CanvasProject } from '../lib/canvas-archive-types.ts'
import { appendPng, grant, verifyOriginal } from '../lib/ic/canvas/canvas-png-client.ts'

const originalFetch = globalThis.fetch
test.afterEach(() => {
  globalThis.fetch = originalFetch
})

const ref = { assetId: 'photo', versionId: 'v7' }
const source: CanvasNode = {
  id: 'sea',
  type: 'image',
  title: '海岸',
  position: { x: 0, y: 0 },
  width: 320,
  height: 240,
  ports: [],
  metadata: { storageKey: 'sea.png', assetReference: ref },
}
const canvas: CanvasProject = {
  id: 'board',
  name: '海报',
  version: 3,
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  deletedAt: null,
  document: {
    nodes: [source],
    edges: [],
    media: [],
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    showImageInfo: false,
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: false, width: 270 },
    agentPanel: { open: false, width: 360 },
  },
}
const preview = '/api/ic/canvas/ws/canvases/board/media/preview?version=3&nodeId=sea'
const signal = new AbortController().signal

test('IC-003 即使原件响应有效也不能读取其他画布或旧版', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    return new Response(new Uint8Array(12), { status: 206, headers: { 'Content-Type': 'image/png' } })
  }
  const results = await Promise.allSettled([
    verifyOriginal(
      canvas,
      source,
      '/api/ic/canvas/ws/canvases/other/media/preview?version=2&nodeId=other',
      signal,
    ),
    verifyOriginal(canvas, source, preview.replace('version=3', 'version=2'), signal),
  ])
  expect(calls).toEqual([])
  expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
})

test('IC-003 原件路径、工作空间及查询必须唯一匹配，合法编码与参数顺序均可读', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    return new Response(new Uint8Array(12), { status: 206, headers: { 'Content-Type': 'image/png' } })
  }
  for (const src of [
    preview.replace('/ws/', '/another/'),
    preview.replace('/board/', '/other/'),
    preview.replace('nodeId=sea', 'nodeId=other'),
    preview.replace('/ws/', '/%2e%2e/'),
    preview.replace('/ws/', '/ws%2fextra/'),
    preview.replace('/ws/', '/%zz/'),
    preview.replace('/board/', '/other/../board/'),
    preview.replace('/preview?', '/preview/extra?'),
    preview.replace('version=3', 'version=03'),
    preview + '&version=3',
    preview + '&%6EodeId=other',
    preview + '&',
    preview + '#other',
  ]) {
    await expect(verifyOriginal(canvas, source, src, signal, 'ws')).rejects.toThrow('同版原件')
  }
  expect(calls).toEqual([])
  const photo = { ...source, id: 'photo:1' }
  const saved = { ...canvas, id: 'board:2', document: { ...canvas.document, nodes: [photo] } }
  const path = '/api/ic/canvas/ws%3A1/canvases/board%3A2/media/preview'
  await verifyOriginal(saved, photo, path + '?nodeId=photo%3a1&version=3', signal, 'ws:1')
  expect(calls).toEqual([path + '?version=3&nodeId=photo%3A1'])
})

test('IC-003 不能凭同名节点为未保存或换版的原件授权', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url) => {
    calls.push(url)
    return Response.json({ status: 'ok', reference: { state: 'active', projectId: 'p', ...ref } })
  }
  for (const node of [
    { ...source, id: 'unsaved' },
    { ...source, metadata: { ...source.metadata, storageKey: 'other.png' } },
    { ...source, metadata: { ...source.metadata, assetReference: { ...ref, assetId: 'other' } } },
    { ...source, metadata: { ...source.metadata, assetReference: { ...ref, versionId: 'v6' } } },
    { ...source, metadata: { ...source.metadata, assetReference: { ...ref, referenceId: 'other' } } },
    { ...source, metadata: { ...source.metadata, assetReference: { ...ref, versionLinkId: 'other' } } },
  ]) {
    await expect(grant('ws', canvas, node, 'p', signal)).rejects.toThrow()
    await expect(verifyOriginal(canvas, node, preview, signal)).rejects.toThrow()
  }
  const duplicate = { ...canvas, document: { ...canvas.document, nodes: [source, source] } }
  await expect(grant('ws', duplicate, source, 'p', signal)).rejects.toThrow()
  expect(calls).toEqual([])
})

test('IC-003 原件同版才读取前 12 字节，异源或版本不同不发请求', async () => {
  const requests: unknown[] = []
  globalThis.fetch = async (url, init) => {
    requests.push([url, init?.headers, init?.redirect, init?.cache])
    return new Response(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13), {
      status: 206,
      headers: { 'Content-Type': 'image/png', 'Content-Range': 'bytes 0-11/256' },
    })
  }
  const stale = { ...source, metadata: { ...source.metadata, assetReference: { ...ref, versionId: 'v6' } } }
  await expect(verifyOriginal(canvas, stale, preview, signal)).rejects.toThrow()
  await expect(verifyOriginal(canvas, source, 'https://example.invalid' + preview, signal)).rejects.toThrow()
  expect(requests).toEqual([])
  await verifyOriginal(canvas, source, preview, signal)
  expect(requests).toEqual([[preview, { Range: 'bytes=0-11' }, 'error', 'no-store']])
})

test('IC-003 授权携带来源，403 不降级，旧版回执不能确认成功', async () => {
  const calls: unknown[] = []
  globalThis.fetch = async (url, init) => {
    if (typeof init?.body !== 'string') throw Error('缺少授权请求')
    calls.push([url, init.method, JSON.parse(init.body)])
    return Response.json({ message: '素材已撤权' }, { status: 403 })
  }
  await expect(grant('ws', canvas, source, 'p', signal)).rejects.toThrow('素材已撤权')
  expect(calls).toEqual([
    [
      '/api/workbench/workspaces/ws/workbenches/ic/projects/p/assets/photo/references',
      'POST',
      { versionId: 'v7', sourceCanvas: { canvasId: 'board', version: 3, nodeId: 'sea' } },
    ],
  ])
  globalThis.fetch = async () =>
    Response.json({
      status: 'ok',
      reference: { state: 'active', projectId: 'p', assetId: 'photo', versionId: 'v6' },
    })
  await expect(grant('ws', canvas, source, 'p', signal)).rejects.toThrow('项目没有有效的同版授权')
})

const input = {
  workspace: 'ws',
  canvas,
  source,
  board: { dirty: false, pendingImports: [], snapshot: canvas.document },
  signal,
  verify: async () => {},
}
const piece = {
  node: { id: 'tile', position: { x: -1.2345678, y: 12 } },
  png: new Blob([Uint8Array.of(137, 80, 78, 71)], { type: 'image/png' }),
}

test('IC-003 追加超限不写，版本冲突不追写也不回读', async () => {
  const calls: Request[] = []
  globalThis.fetch = async (url, init) => {
    if (typeof url !== 'string') throw Error('无效请求')
    calls.push(new Request(new URL(url, 'http://127.0.0.1'), init))
    return Response.json({ message: '版本冲突' }, { status: 412 })
  }
  const saved: CanvasProject[] = []
  const submit = (pieces: (typeof piece)[]) => appendPng(input, pieces, (base) => saved.push(base))
  await expect(submit(Array.from({ length: 65 }, () => piece))).rejects.toThrow('最多 64 张')
  const block = new Blob([new Uint8Array(1024 * 1024)])
  await expect(
    submit([{ ...piece, png: new Blob(Array.from({ length: 65 }, () => block)) }]),
  ).rejects.toThrow('64 MiB')
  expect(calls).toEqual([])
  await expect(submit([piece])).rejects.toThrow('版本冲突')
  expect(calls).toHaveLength(1)
  const request = calls[0]!
  const url = new URL(request.url)
  expect(request.method).toBe('POST')
  expect(url.pathname).toBe('/api/ic/canvas/ws/canvases/board/media/png')
  expect(request.headers.get('Content-Type')).toBe('image/png')
  const bytes = new Uint8Array(await request.arrayBuffer())
  expect([...bytes]).toEqual([137, 80, 78, 71])
  expect(Object.fromEntries(url.searchParams)).toEqual({
    expectedVersion: '3',
    sourceNodeId: 'sea',
    nodeId: 'tile',
    x: '-1.234568',
    y: '12',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  })
  expect(saved).toEqual([])
})

test('IC-003 追加回执丢失只回读一次，摘要不符不认领其他写入', async () => {
  const calls: string[] = []
  const node = { ...source, id: 'tile', metadata: { ...source.metadata, sha256: '0'.repeat(64) } }
  const document = {
    ...canvas.document,
    nodes: [source, node],
    edges: [{ id: 'link', fromNodeId: 'sea', toNodeId: 'tile', fromPortId: 'out', toPortId: 'in' }],
  }
  globalThis.fetch = async (url, init) => {
    if (typeof url !== 'string') throw Error('无效请求')
    calls.push((init?.method ?? 'GET') + ' ' + url.split('?')[0])
    if (init?.method === 'POST') throw Error('丢失响应')
    return Response.json({ status: 'ok', canvas: { ...canvas, version: 4, document } })
  }
  await expect(appendPng(input, [piece], () => {})).rejects.toThrow('未确认保存结果')
  expect(calls).toEqual([
    'POST /api/ic/canvas/ws/canvases/board/media/png',
    'GET /api/ic/canvas/ws/canvases/board',
  ])
})
