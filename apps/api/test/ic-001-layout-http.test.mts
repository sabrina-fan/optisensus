import { layoutSummaries } from '../src/canvas-store-layout.ts'
import type { ApiResponse } from './support/identity-http-client.mts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  acceptInvitation,
  inviteMember,
  removeMember,
} from './support/permissions-http-flow.mts'
import { startCanvasApiHarness } from './support/canvas-http-setup.mts'
import {
  canvasesPath,
  createCanvas,
  openCanvas,
  deleteCanvas,
  saveCanvasDocument,
} from './support/canvas-http-client.mts'
import { canvasFixtureDocument } from './support/canvas-http-fixture.mts'

function sample() {
  const doc = canvasFixtureDocument()
  doc.nodes = doc.nodes.slice(0, 2)
  delete doc.nodes[0]!.metadata.groupId
  doc.nodes[0]!.position = { x: -100, y: 20 }
  doc.nodes[1]!.position = { x: 360, y: 360 }
  doc.edges = doc.edges.slice(0, 1)
  return doc
}

async function firstSummary(read: () => Promise<ApiResponse>) {
  const result = await read()
  assert.equal(result.status, 200)
  assert.doesNotMatch(
    result.text,
    /cuts|video-1|audio-1|storageKey|mp4|sha256|metadata|document|projects\/|example.test|ns_/,
  )
  const { canvases } = result.body as { canvases: { layout?: unknown; version: number }[] }
  assert.equal(canvases.length, 2)
  assert.equal(canvases[1]!.layout, undefined)
  return canvases[0]!
}

test('IC-001 只读目录使用同版本几何，隔离未授权和已删除正文', async () => {
  const h = await startCanvasApiHarness()
  try {
    let ctx = h.ctx
    const account = await createActiveAccount(ctx, 'layout@example.test', '画布')
    const workspaceId = await createWorkspace(ctx, '布局', account.email)
    const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
    const group = { account, workspaceId, namespace, workbench: 'ic' as const }
    const path = canvasesPath(group)
    const document = sample()
    const item = await createCanvas(ctx, group, { name: '目录', document })
    await createCanvas(ctx, group, { name: '空白' })
    const viewer = await createActiveAccount(ctx, 'layout-viewer@example.test', '只读')
    const read = () => ctx.client.request(path + '?includeDeleted=true', { cookie: viewer.cookie })
    const denied = await read()
    assert.ok([403, 404].includes(denied.status))
    assert.doesNotMatch(denied.text, /layout|目录/)
    await acceptInvitation(
      ctx,
      viewer.cookie,
      await inviteMember(ctx, account.cookie, workspaceId, viewer.email, 'viewer'),
    )
    assert.deepEqual((await firstSummary(read)).layout, {
      nodes: [
        [0, 0, 680, 320],
        [920, 680, 680, 320],
      ],
      edges: [[0, 1]],
    })
    document.nodes[1]!.position.x = 300
    const saved = await saveCanvasDocument(ctx, group, { canvasId: item.id, expectedVersion: 1, document })
    ctx = await h.restart()
    assert.deepEqual(await openCanvas(ctx, { ...group, account: viewer }, item.id), saved)
    const latest = await firstSummary(read)
    assert.equal(latest.version, 2)
    assert.deepEqual(latest.layout, {
      nodes: [
        [60, 0, 680, 320],
        [860, 680, 680, 320],
      ],
      edges: [[0, 1]],
    })
    await removeMember(ctx, account.cookie, workspaceId, viewer.userId)
    const revoked = await read()
    assert.ok([403, 404].includes(revoked.status))
    assert.doesNotMatch(revoked.text, /layout|目录/)
    await deleteCanvas(ctx, group, { canvasId: item.id, expectedVersion: 2 })
    assert.equal(
      (
        await firstSummary(() =>
          ctx.client.request(path + '?includeDeleted=true', { cookie: account.cookie }),
        )
      ).layout,
      undefined,
    )
  } finally {
    await h.stop()
  }
})

test('IC-001 目录保序限量，损坏和超过 64 节点的文档不提供缩略', () => {
  const document = sample()
  const rows = Array.from({ length: 25 }, (_, i) => ({
    summary: {
      id: 'p' + i,
      name: '画布',
      version: 1,
      status: 'active' as const,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(i).toISOString(),
      deletedAt: null,
    },
    document,
  }))
  const items = layoutSummaries(rows)
  assert.deepEqual(
    items.map((item) => item.id),
    rows.map((row) => row.summary.id),
  )
  assert.equal(items[0]!.layout, undefined)
  assert.equal(items.filter((item) => item.layout).length, 24)
  const nodes = Array.from({ length: 65 }, (_, i) => ({ ...document.nodes[1], id: 'node-' + i }))
  const oversized = { ...document, nodes, edges: [] }
  const broken = { ...document, edges: [{ ...document.edges[0], toNodeId: 'missing' }] }
  const fallback = layoutSummaries([oversized, broken, null].map((raw) => ({ ...rows[0]!, document: raw })))
  assert.ok(fallback.every((item) => !('layout' in item)))
})
