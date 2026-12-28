import assert from 'node:assert/strict'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import {
  pendingOutbox,
  drainPendingOutboxByHolder,
} from './personal-assets-http-canvas-integrity-fixtures.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import { createCanvas } from './canvas-http-client.mts'
import {
  canvasNode,
  codeOf,
  createEntry,
  groupOf,
  saveDocument,
  savedCanvas,
} from './personal-assets-http-canvas-shared.mts'
import {
  createIcWorkspace,
  type IcWorkspace,
  listPersonal,
  requestPersonal,
  syntheticPng,
} from './personal-assets-http-setup.mts'

async function prepareReference(ctx: FlowContext, label: string) {
  const workspace = await createIcWorkspace(ctx, 'concurrent-' + label)
  const group = groupOf(workspace)
  const entry = await createEntry(ctx, workspace, {
    kind: 'image',
    title: '登记时并发删除',
    fileName: 'concurrent.png',
    contentType: 'image/png',
    contentBase64: syntheticPng(79, 205).toString('base64'),
  })
  const canvas = await createCanvas(ctx, group, { name: '引用目标并发校验' })
  const node = canvasNode('text', '引用目标', 80)
  const saved = savedCanvas(
    await saveDocument(ctx, {
      group,
      canvasId: canvas.id,
      expectedVersion: canvas.version,
      document: { ...canvas.document, nodes: [node] },
    }),
  )
  return { workspace, group, entry, canvas, node, saved }
}

export async function checkConcurrentRemoval(
  ctx: FlowContext,
  env: ApiHttpTestEnvironment,
  removed: 'node' | 'asset',
  failRelease = false,
) {
  const { platform } = env
  const { workspace, group, entry, canvas, node, saved } = await prepareReference(
    ctx,
    removed + (failRelease ? '-retry' : ''),
  )
  const {
    workspaceId,
    account: { cookie },
  } = group
  const gate = platform.pauseNextHold()
  const pending = requestPersonal(ctx, cookie, workspaceId, `/entries/${entry.id}/references`, {
    body: { target: `canvas:${canvas.id}:node:${node.id}` },
  })
  try {
    await gate.started
    if (removed === 'node') {
      savedCanvas(
        await saveDocument(ctx, {
          group,
          canvasId: canvas.id,
          expectedVersion: saved.version,
          document: canvas.document,
        }),
      )
    } else {
      const removal = await requestPersonal(ctx, cookie, workspaceId, `/entries/${entry.id}/delete`, {
        body: {},
      })
      assert.equal(removal.status, 200, removal.text)
    }
    if (failRelease) platform.failNext('release')
  } finally {
    gate.release()
  }
  const response = await pending
  assert.equal(response.status, removed === 'node' ? 400 : 404)
  assert.equal(
    codeOf(response),
    removed === 'node' ? 'PERSONAL_ASSET_INVALID_INPUT' : 'PERSONAL_ASSET_NOT_FOUND',
  )
  const current = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(current.receipt.revision, removed === 'node' ? 1 : 2)
  assert.deepEqual(
    current.entries.flatMap((item) => item.references),
    [],
  )
  const expected = removed === 'node' ? [`personal-entry:${entry.id}`] : []
  if (failRelease) await verifyDeferredRelease(env, workspace, entry.assetVersionId!)
  assert.deepEqual(await pendingOutbox(env, workspace), [])
  assert.deepEqual(platform.activeHolds(entry.assetVersionId!), expected)
}

async function verifyDeferredRelease(env: ApiHttpTestEnvironment, workspace: IcWorkspace, versionId: string) {
  const rows = await pendingOutbox(env, workspace)
  assert.equal(rows.length, 1)
  const [row] = rows
  assert.ok(row)
  assert.equal(row.platformVersionId, versionId)
  assert.match(row.holderId, /^personal-ref:/u)
  assert.equal(env.platform.isHeld(row.platformVersionId, row.holderId), true)
  await drainPendingOutboxByHolder(env, workspace, row.holderId)
}
