import { createHash } from 'node:crypto'
import { revokeEntitlement } from './permissions-http-flow.mts'
import assert from 'node:assert/strict'
import { configureMedia, usage } from './edit-revision-auto-frames.mts'
import { revReq } from './edit-revision-http-flow.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'

async function setup(env: ApiHttpTestEnvironment, s: Parameters<typeof usage>[0]) {
  const { ctx, target, editId } = s
  const prepare = (more = {}) =>
    revReq(ctx, target, editId, '/layout-preview', {
      method: 'POST',
      body: { slot: 'B', expectedFlowVersion: 1, ...more },
    })
  const held = () => env.platform.holdEvents.filter((e) => e.action === 'acquire').length
  const before = held()
  const [rendered, duplicate] = await Promise.all([prepare(), prepare()])
  assert.deepEqual(duplicate.body, rendered.body)
  assert.equal(held(), before + 1)
  assert.equal(rendered.status, 200, rendered.text.slice(0, 120))
  const { renderId, outputVersionId } = rendered.body as { renderId: string; outputVersionId: string }
  assert.ok(renderId && outputVersionId)
  assert.deepEqual((await prepare()).body, rendered.body)
  assert.equal((await prepare({ expectedFlowVersion: 2 })).status, 409)
  assert.equal((await prepare({ slot: 'A', renderId })).status, 409)
  const points = configureMedia(env.simulator!, outputVersionId, 'render')
  env.simulator!.dropNextReceiptAfterPersist()
  const res = await prepare({ renderId })
  assert.equal(res.status, 200, res.text.slice(0, 120))
  const { layoutPreview, previewUrl } = res.body as {
    layoutPreview: { slot: string; renderId: string; versionId: string; sha256: string }
    previewUrl: string
  }
  assert.equal(layoutPreview.slot, 'B')
  assert.equal(layoutPreview.renderId, renderId)
  assert.ok(previewUrl)
  assert.equal(new URL(previewUrl).hostname, '127.0.0.1')
  const viewed = await fetch(previewUrl, { redirect: 'error' })
  assert.ok(viewed.ok)
  assert.equal(
    createHash('sha256')
      .update(Buffer.from(await viewed.arrayBuffer()))
      .digest('hex'),
    layoutPreview.sha256,
  )
  assert.deepEqual(points, [500])
  const after = await usage(s)
  assert.deepEqual(
    ((await prepare({ renderId })).body as { layoutPreview: unknown }).layoutPreview,
    layoutPreview,
  )
  assert.deepEqual((await usage(s)).counts, after.counts)
  assert.deepEqual(points, [500])
  return { layoutPreview, outputVersionId, after, points, prepare }
}
export async function checkLayout(env: ApiHttpTestEnvironment, s: Parameters<typeof usage>[0]) {
  const { ctx, target, editId } = s
  const { layoutPreview, outputVersionId, after, points, prepare } = await setup(env, s)
  const sim = env.modelsSimulator!
  const calls = () => sim.requests.filter((r) => r.method === 'POST' && r.path.endsWith('/invocations'))
  const n = calls().length
  const patch = (change = {}, other = {}) =>
    revReq(ctx, target, editId, '/patches/generate', {
      method: 'POST',
      body: {
        ...s.base,
        expectedFlowVersion: 1,
        annotationIds: [],
        inputVersion: 2,
        profileKey: s.profileKey,
        visionMode: 'original',
        layoutPreview: { ...layoutPreview, ...change },
        idempotencyKey: 'layout-test',
        ...other,
      },
    })
  assert.equal((await patch({}, { visionMode: undefined })).status, 400)
  for (const change of [{ slot: 'A' }, { versionId: outputVersionId }, { sha256: '0'.repeat(64) }])
    assert.equal((await patch(change)).status, 409)
  assert.equal(calls().length, n)
  assert.deepEqual((await usage(s)).counts, after.counts)
  sim.loseNextResponseAfterCommit()
  const first = await patch()
  assert.equal(first.status, 201, first.text.slice(0, 160))
  checkAttachment(calls().at(-1)!.body, layoutPreview)
  const paid = await usage(s)
  assert.equal(paid.reservations.length, after.reservations.length + 1)
  assert.equal((await patch()).status, 200)
  assert.equal((await patch({ slot: 'A' })).status, 409)
  assert.deepEqual((await usage(s)).counts, paid.counts)
  assert.equal(calls().length, n + 1)
  assert.deepEqual(points, [500])

  await invalidate(s, prepare)
  assert.equal((await patch({}, { idempotencyKey: 'changed', expectedFlowVersion: 2 })).status, 409)
  assert.deepEqual((await usage(s)).counts, paid.counts)
  const holds = env.platform.holdEvents.length
  const stopped = await revReq(ctx, target, editId, '/pause', {
    method: 'POST',
    body: { version: 2, targetStage: 'sample', slot: 'B' },
  })
  assert.equal(stopped.status, 200)
  assert.equal((await prepare({ expectedFlowVersion: 2 })).status, 409)
  assert.equal(env.platform.holdEvents.length, holds)
  assert.deepEqual((await usage(s)).counts, paid.counts)
  await revokeEntitlement(ctx, target.group.account.cookie, target.group.workspaceId, 'cy')
  assert.equal((await prepare({ expectedFlowVersion: 2 })).status, 403)
  assert.equal((await patch()).status, 403)
  assert.equal(calls().length, n + 1)
  assert.deepEqual(points, [500])
}

async function invalidate(
  { ctx, target, editId }: Parameters<typeof usage>[0],
  prepare: Awaited<ReturnType<typeof setup>>['prepare'],
) {
  const changed = await revReq(ctx, target, editId, '/rechoose', { method: 'POST', body: { version: 1 } })
  assert.equal(changed.status, 200)
  assert.equal((await prepare()).status, 409)
}

function checkAttachment(body: unknown, layoutPreview: Awaited<ReturnType<typeof setup>>['layoutPreview']) {
  const out = body as { input: { messages: { content: [{ text: string }, ...unknown[]] }[] } }
  const [txt, ...attached] = out.input.messages[1]!.content
  assert.match(txt.text, /"slot":"B"/u)
  assert.deepEqual(attached, [
    {
      type: 'image_asset',
      sample: {
        assetVersionId: layoutPreview.versionId,
        digest: layoutPreview.sha256,
        mediaType: 'image/jpeg',
      },
    },
  ])
}
