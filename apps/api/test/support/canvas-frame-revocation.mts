import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { CanvasDocument } from '../../src/canvas/index.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { assertCanvasFailure, canvasPath, createCanvas, openCanvas } from './canvas-http-client.mts'

type FrameInput = { group: SyntheticGroup; document: CanvasDocument; bytes: Buffer }

async function holdScenario(ctx: PermissionContext, { group, document, bytes }: FrameInput) {
  const board = await createCanvas(ctx, group, { name: '持有撤权', document })
  const submit = () =>
    ctx.client.request(canvasPath(group, board.id) + '/media/frame', {
      method: 'POST',
      cookie: group.account.cookie,
      body: { expectedVersion: board.version, sourceNodeId: 'video-1', frame: 'current', currentTime: 0.75 },
    })
  return { group, board, bytes, submit }
}

type HoldScenario = Awaited<ReturnType<typeof holdScenario>>

async function assertFramePersistence(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  { group, board, bytes }: HoldScenario,
  other: HoldScenario,
) {
  const { workspaceId, namespace: ownerNamespace } = group
  const events = env.platform.holdEvents.filter(
    (e) => e.action === 'acquire' && e.holderId.startsWith('canvas-frame:' + board.id + ':'),
  )
  assert.ok(events.length > 0)
  const { connectCanvasStore } = (await import(
    new URL('../../dist/canvas-store.js', import.meta.url).href
  )) as typeof import('../../src/canvas-store.ts')
  const { connectAssetStore } = (await import(
    new URL('../../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../../src/asset-store.ts')
  const runtime = env.space.runtimeEnv
  const canvases = await connectCanvasStore(runtime.OPTISENSUS_CANVAS_DATABASE_URL!)
  try {
    const saved = await canvases.open({
      scope: { workspaceId, ownerNamespace, workbench: 'ic' },
      projectId: board.id,
    })
    assert.equal(saved.version, board.version)
    assert.deepEqual(saved.document, board.document)
  } finally {
    await canvases.disconnect()
  }
  const assets = await connectAssetStore(runtime.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    for (const event of events) {
      assert.equal(event.ownerNamespace, ownerNamespace)
      assert.equal(env.platform.isHeld(event.versionId, event.holderId), false)
      assert.equal(await assets.referenceByHolder(event.holderId, workspaceId, ownerNamespace), null)
    }
    const digest = createHash('sha256').update(bytes).digest('hex')
    assert.deepEqual(await assets.versionLinksBySha256(digest, workspaceId, ownerNamespace), [])
    assert.deepEqual(await assets.assetsForProject(board.id, workspaceId, ownerNamespace), [])

    const saved = await openCanvas(ctx, other.group, other.board.id)
    assert.equal(saved.version, 2)
    assert.equal(saved.document.media[1]?.sha256, createHash('sha256').update(other.bytes).digest('hex'))
    const node = saved.document.nodes[1]!
    const version = node.metadata.derivedAssetVersionId
    assert.ok(typeof version === 'string')
    const holder = 'canvas-frame:' + saved.id + ':' + node.id
    assert.ok(env.platform.isHeld(version, holder))
    const ref = await assets.referenceByHolder(holder, other.group.workspaceId, other.group.namespace)
    assert.equal(ref?.state, 'active')
    assert.equal(ref?.platformVersionId, version)
  } finally {
    await assets.disconnect()
  }
}

export async function assertFrameRevocation(
  env: ApiHttpTestEnvironment,
  ctx: PermissionContext,
  prepare: (label: string) => Promise<FrameInput>,
) {
  const revoked = await holdScenario(ctx, await prepare('revoked'))
  const other = await holdScenario(ctx, await prepare('allowed'))
  const gate = env.platform.pauseNextHold()
  const pending = revoked.submit()
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有阶段 ' + r.status))])
    const removed = await ctx.client.request(
      '/v1/workspaces/' + revoked.group.workspaceId + '/entitlements/ic',
      {
        method: 'DELETE',
        cookie: revoked.group.account.cookie,
      },
    )
    assert.equal(removed.status, 200)
    const response = await other.submit()
    assert.equal(response.status, 200, response.text)
  } finally {
    gate.release()
  }
  assertCanvasFailure(await pending, 403, 'WORKBENCH_FORBIDDEN')
  await assertFramePersistence(env, ctx, revoked, other)
}
