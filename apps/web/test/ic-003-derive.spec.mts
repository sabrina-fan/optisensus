import { deriveCanvasMedia } from '../lib/canvas-archive-client.ts'
import { expect, test } from '@playwright/test'
import { proxyCanvasArchiveToBusinessApi } from '../lib/canvas-archive-proxy.ts'
import { jsonRequest, withUpstream, type Observation } from './support/route-upstream.mts'

const url = '/api/ic/canvas/ws-one/canvases/canvas-one/media/derive'
const headers = {
  Origin: 'http://127.0.0.1',
  'Content-Type': 'application/json',
  Cookie: 'synthetic=session',
}
const input = {
  expectedVersion: 1,
  sourceNodeId: 'video:cut',
  operation: 'video-trim' as const,
  requestId: crypto.randomUUID(),
  startMs: 500,
  endMs: 1500,
}
function send(body: unknown, path = url, method = 'POST') {
  return proxyCanvasArchiveToBusinessApi(
    jsonRequest(path, { method, headers, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) }),
  )
}

test('IC-003 同源派生仅转发合法 POST 与当前会话到指定空间画布', async () => {
  const seen: Observation[] = []
  await withUpstream(
    (req) => {
      seen.push(req)
      return { status: 202, body: JSON.stringify({ status: 'pending' }) }
    },
    async () => {
      const response = await send(input)
      expect(response.status).toBe(202)
      expect(await response.json()).toEqual({ status: 'pending' })
      expect(response.headers.get('cache-control')).toBe('no-store')
      for (const method of ['GET', 'PUT', 'PATCH', 'DELETE'])
        expect((await send(input, url, method)).status).toBe(405)
      const foreign = jsonRequest(url, {
        method: 'POST',
        headers: { ...headers, Origin: 'https://example.invalid' },
        body: JSON.stringify(input),
      })
      expect((await proxyCanvasArchiveToBusinessApi(foreign)).status).toBe(403)
      for (const path of [url + '?source=unsafe', url + '/other', url.replace('canvas-one', 'archive')])
        expect((await send(input, path)).status).toBe(400)
      for (const bad of [
        { storageKey: 'forbidden' },
        { url: 'https://example.invalid' },
        { operation: 'audio-extract' },
        { requestId: '' },
        { sourceNodeId: 'https://example.invalid/file' },
        { startMs: 1.2 },
        { endMs: 500 },
        { endMs: 999 },
        { operation: 'audio-trim', startMs: 0, endMs: 499 },
        { expectedVersion: 0 },
      ])
        expect((await send({ ...input, ...bad })).status).toBe(400)
    },
  )
  expect(seen).toHaveLength(1)
  expect(seen[0]).toMatchObject({
    method: 'POST',
    cookie: headers.Cookie,
    url: '/v1/workbench/workspaces/ws-one/workbenches/ic/canvases/canvas-one/media/derive',
  })
  expect(JSON.parse(seen[0]!.body)).toEqual(input)
})

const derived = { nodeId: 'clip', edgeId: 'line' }
const canvas = {
  id: 'canvas-one',
  version: 2,
  name: '合成',
  createdAt: 'date',
  updatedAt: 'date',
  deletedAt: null,
  status: 'active',
  document: {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'dots',
    media: [],
    nodes: [
      { id: 'video:cut', type: 'video' },
      { id: 'clip', type: 'video' },
    ],
    edges: [{ id: 'line', fromNodeId: 'video:cut', toNodeId: 'clip' }],
  },
}

test('IC-003 派生客户端以相同参数恢复未决，只接受对应画布和派生连线', async () => {
  const original = globalThis.fetch
  const calls: unknown[] = []
  let response: () => Response = () => Response.json({ status: 'pending' }, { status: 202 })
  globalThis.fetch = async (path, init) => {
    expect(path).toBe(url)
    expect(init?.credentials).toBe('same-origin')
    if (typeof init?.body !== 'string') throw new Error('expected JSON')
    calls.push(JSON.parse(init.body))
    return response()
  }
  try {
    const submit = () => deriveCanvasMedia('ws-one', 'canvas-one', input)
    expect(await submit()).toEqual({ ok: true, value: { status: 'pending' } })
    expect(calls).toEqual([input])
    response = () => Response.json({ status: 'ok', canvas, derived })
    expect(await submit()).toEqual({ ok: true, value: { status: 'ok', canvas, derived } })
    expect(calls).toEqual([input, input])
    for (const invalid of [
      { status: 'pending' },
      { status: 'ok', canvas },
      { status: 'ok', canvas: { ...canvas, id: 'other' }, derived },
      { status: 'ok', canvas: { ...canvas, version: 1 }, derived },
      { status: 'ok', canvas, derived: { ...derived, edgeId: 'wrong' } },
    ]) {
      response = () => Response.json(invalid)
      expect((await submit()).ok).toBe(false)
    }
    response = () => Response.json({ code: 'STALE', message: '版本变化' }, { status: 412 })
    expect(await submit()).toMatchObject({ ok: false, error: { status: 412, code: 'STALE' } })
    response = () => {
      throw new Error('offline')
    }
    expect(await submit()).toMatchObject({ ok: false, error: { status: 0 } })
    expect(calls).toHaveLength(9)
  } finally {
    globalThis.fetch = original
  }
})
