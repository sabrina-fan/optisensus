import assert from 'node:assert/strict'
import test from 'node:test'
import { listCanvases } from '../lib/canvas-archive-client.ts'

test('画布目录只用原列表 GET，默认不读布局，旧响应和异常布局都能打开', async (t) => {
  const summary = {
    id: 'p',
    name: '画布',
    status: 'active',
    version: 1,
    createdAt: 'now',
    updatedAt: 'now',
    deletedAt: null,
  }
  const nodes = [
    [0, 0, 100, 200],
    [500, 300, 400, 200],
  ]
  const layout = { nodes, edges: [[0, 1]] }
  const rows = [
    { ...summary, layout },
    summary,
    { ...summary, layout: { nodes, edges: [[0, 2]] } },
    { ...summary, layout: { nodes: [['address', 0, 1, 1]], edges: [] } },
    { ...summary, layout: { nodes: Array(65).fill(nodes[0]), edges: [] } },
    { ...summary, layout: { nodes: [[1599, 0, 2, 2]], edges: [] } },
    { ...summary, layout, status: 'deleted', deletedAt: 'now' },
  ]
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push((init.method ?? 'GET') + ' ' + url)
    return Response.json({ status: 'ok', canvases: rows })
  })
  const old = await listCanvases('space')
  assert.ok(old.ok)
  assert.ok(old.value.every((row) => !('layout' in row)))
  const result = await listCanvases('space', { includeLayout: true })
  assert.ok(result.ok)
  assert.deepEqual(
    result.value.map((row) => row.layout),
    [layout, undefined, undefined, undefined, undefined, undefined, undefined],
  )
  assert.deepEqual(calls, Array(2).fill('GET /api/ic/canvas/space/canvases'))
})
