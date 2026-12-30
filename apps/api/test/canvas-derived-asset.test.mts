import './canvas-png-http.mts'
import './canvas-reference-http.mts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { isRecord } from '../src/mp-005-contract-base.ts'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { syntheticPng, uploadNewAsset } from './support/assets-http-flow.mts'
import { exportArchive, importArchive } from './support/canvas-archive-http.mts'
import { canvasPath, createCanvas, openCanvas, saveCanvasDocument } from './support/canvas-http-client.mts'
import { mediaDocument, mediaNode } from './support/canvas-media-fixture.mts'
import { previewContext, syntheticVideo } from './support/preview-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './support/projects-http-flow.mts'
import { readZipEntries } from './support/popost-fixtures.mts'

async function scenario(env: ApiHttpTestEnvironment, label = 'derived') {
  const ctx = previewContext(env)
  const group = await createSyntheticGroup(ctx, label, 'ic')
  const project = await createNamedProject(ctx, group, '来源项目')
  const asset = await uploadNewAsset(ctx, group, project, {
    bytes: syntheticVideo(21, 64),
    fileName: 'source.mp4',
    contentType: 'video/mp4',
    name: '测试视频',
    category: 'video',
    purpose: 'source',
  })
  const versionId = asset.version.versionId
  const sourceRef = { assetId: asset.asset.id, referenceId: asset.reference.id, versionId }
  const video = mediaNode('video', 'video', '来源', 'video:source', {
    assetReference: sourceRef,
    mimeType: 'video/mp4',
    bytes: asset.bytes.length,
  })
  const media = {
    storageKey: 'video:source',
    path: 'projects/test/files/source.mp4',
    mimeType: 'video/mp4',
    bytes: asset.bytes.length,
    sha256: asset.sha256,
  }
  const original = await createCanvas(ctx, group, {
    name: '派生',
    document: { ...mediaDocument(), nodes: [video], edges: [], media: [media] },
  })
  const png = syntheticPng(18, 96)
  assert.ok(env.simulator)
  env.simulator.setProbe(versionId, {
    width: 320,
    height: 180,
    codedWidth: 320,
    codedHeight: 180,
    durationPts: 1200,
    timeBaseDenominator: 1000,
    frameRateNumerator: 25,
    hasAudio: false,
  })
  env.simulator.setFrameFixture(versionId, { bytes: png, width: 320, height: 180 })
  const path = canvasPath(group, original.id)
  const cookie = group.account.cookie
  const capture = (expectedVersion = 1) =>
    ctx.client.request(path + '/media/frame', {
      cookie,
      method: 'POST',
      body: { expectedVersion, frame: 'current', currentTime: 0.75, sourceNodeId: 'video' },
    })
  return { ctx, group, original, sourceRef, png, path, cookie, capture, project }
}

test('IC-003 取帧后立即重开、预览、导出与重导，无需另行上传 PNG', async (t) => {
  const extraEnv: Record<string, string> = {}
  const env = await startApiHttpTestEnvironment({
    batch: 'canvasframe',
    label: '画布派生结果',
    media: true,
    extraEnv,
  })
  t.after(() => env.stop())
  const { ctx, group, original, sourceRef, png, path, cookie, capture } = await scenario(env)
  const response = await capture()
  assert.equal(response.status, 200)
  const saved = await openCanvas(ctx, group, original.id)
  const archive = await exportArchive(ctx, group, saved.id)
  assert.equal(archive.status, 200)
  assert.equal(saved.version, 2)
  assert.deepEqual(saved.document.nodes[0], original.document.nodes[0])
  const node = saved.document.nodes[1]!
  assert.deepEqual(node.metadata.sourceAssetReference, sourceRef)
  assert.equal(node.metadata.sourceStorageKey, 'video:source')
  const version = node.metadata.derivedAssetVersionId
  assert.ok(typeof version === 'string')
  assert.ok(env.platform.isHeld(version, 'canvas-frame:' + original.id + ':' + node.id))
  assert.equal((await capture()).status, 412)
  // The simulator signs grants for its storage origin, not the separate execution gateway.
  extraEnv.TC_PLATFORM_BASE_URL = env.platform.url
  await env.restart()
  const fresh = previewContext(env)
  assert.deepEqual(await openCanvas(fresh, group, saved.id), saved)
  const preview = await fresh.client.request(path + '/media/preview?version=2&nodeId=' + node.id, { cookie })
  assert.equal(preview.status, 200)
  assert.deepEqual(preview.bytes, png)
  const zip = readZipEntries(archive.bytes)
  assert.deepEqual(zip.get(saved.document.media[1]!.path), png)
  const imported = await importArchive(fresh, group, archive.bytes)
  const reopened = await openCanvas(fresh, group, imported.canvases[0]!.id)
  assert.equal(reopened.document.nodes.length, 2)
  assert.equal(reopened.document.edges.length, 1)
  assert.equal(reopened.document.media[1]?.sha256, saved.document.media[1]?.sha256)
  const reimported = reopened.document.nodes[1]!
  assert.deepEqual(
    reimported.metadata.sourceAssetReference,
    reopened.document.nodes[0]!.metadata.assetReference,
  )
  const again = await fresh.client.request(
    canvasPath(group, reopened.id) +
      '/media/preview?version=' +
      reopened.version +
      '&nodeId=' +
      reimported.id,
    { cookie, headers: { Range: 'bytes=12-30' } },
  )
  assert.equal(again.status, 206)
  assert.deepEqual(again.bytes, png.subarray(12, 31))
  assert.equal(env.platform.readGrants.at(-1)?.versionId, version)
  const ref = node.metadata.assetReference
  assert.ok(isRecord(ref))
  assert.equal(ref.versionId, version)
  assert.notEqual(ref.assetId, sourceRef.assetId)
  assert.ok(typeof ref.referenceId === 'string' && typeof ref.versionLinkId === 'string')
})

async function connectAssets(env: ApiHttpTestEnvironment) {
  const mod = (await import(
    new URL('../dist/asset-store.js', import.meta.url).href
  )) as typeof import('../src/asset-store.js')
  return mod.connectAssetStore(env.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
}

type Assets = Awaited<ReturnType<typeof connectAssets>>
type Case = Awaited<ReturnType<typeof scenario>>

async function ensureClean(env: ApiHttpTestEnvironment, assets: Assets, c: Case) {
  const { workspaceId, namespace } = c.group
  const held = env.platform.holdEvents.find((e) =>
    e.holderId.startsWith('canvas-frame:' + c.original.id + ':'),
  )
  assert.ok(held)
  assert.equal(held.ownerNamespace, namespace)
  assert.equal(env.platform.isHeld(held.versionId, held.holderId), false)
  assert.equal(await assets.referenceByHolder(held.holderId, workspaceId, namespace), null)
  const sha = env.platform.version(held.versionId)?.sha256
  assert.ok(sha)
  assert.deepEqual(await assets.versionLinksBySha256(sha, workspaceId, namespace), [])
  assert.deepEqual(await assets.assetsForProject(c.original.id, workspaceId, namespace), [])
}

async function duringHold(env: ApiHttpTestEnvironment, c: Case, change: () => Promise<void>) {
  const gate = env.platform.pauseNextHold()
  const pending = c.capture()
  try {
    await Promise.race([gate.started, pending.then((r) => assert.fail('未到持有阶段 ' + r.status))])
    await change()
  } finally {
    gate.release()
  }
  return pending
}

test('IC-003 持有期间画布版本冲突、源引用撤销或持有失败均回滚本次登记', async (t) => {
  const env = await startApiHttpTestEnvironment({ batch: 'canvasframe', label: '画布派生回滚', media: true })
  t.after(() => env.stop())
  const assets = await connectAssets(env)
  t.after(() => assets.disconnect())
  const race = await scenario(env, 'race')
  const conflict = await duringHold(env, race, () =>
    saveCanvasDocument(race.ctx, race.group, {
      canvasId: race.original.id,
      expectedVersion: 1,
      document: race.original.document,
    }).then(() => undefined),
  )
  assert.equal(conflict.status, 412)
  await ensureClean(env, assets, race)
  const revoked = await scenario(env, 'revoked')
  const denied = await duringHold(env, revoked, async () => {
    const { referenceId, assetId } = revoked.sourceRef
    await assets.setReferenceState(
      {
        workspaceId: revoked.group.workspaceId,
        ownerNamespace: revoked.group.namespace,
        referenceId,
        assetId,
        projectId: revoked.project.id,
      },
      'released',
    )
  })
  assert.equal(denied.status, 409)
  await ensureClean(env, assets, revoked)
  assert.deepEqual(await openCanvas(revoked.ctx, revoked.group, revoked.original.id), revoked.original)
  const failed = await scenario(env, 'failed')
  env.platform.failNext('hold')
  assert.notEqual((await failed.capture()).status, 200)
  await ensureClean(env, assets, failed)
  assert.deepEqual(await openCanvas(failed.ctx, failed.group, failed.original.id), failed.original)
})

test('IC-003 平台释放失败保留待处理补偿，重试不影响新产物', async (t) => {
  const env = await startApiHttpTestEnvironment({ batch: 'canvasframe', label: '画布派生补偿', media: true })
  t.after(() => env.stop())
  const assets = await connectAssets(env)
  t.after(() => assets.disconnect())
  const c = await scenario(env, 'pending')
  const { workspaceId, namespace } = c.group
  const conflict = await duringHold(env, c, async () => {
    await saveCanvasDocument(c.ctx, c.group, {
      canvasId: c.original.id,
      expectedVersion: 1,
      document: c.original.document,
    })
    env.platform.failNext('release')
  })
  assert.equal(conflict.status, 412)
  const pending = await assets.pendingOutbox(workspaceId, namespace)
  const entry = pending.find((r) => r.holderId.startsWith('canvas-frame:' + c.original.id + ':'))
  assert.ok(entry)
  assert.equal(entry.operation, 'release')
  assert.equal((await c.capture(2)).status, 200)
  const saved = await openCanvas(c.ctx, c.group, c.original.id)
  const version = saved.document.nodes[1]!.metadata.derivedAssetVersionId
  assert.ok(typeof version === 'string')
  assert.notEqual(entry.platformVersionId, version)
  assert.ok(env.platform.isHeld(version, entry.holderId))
  const link = await assets.versionLinksBySha256(saved.document.media[1]!.sha256!, workspaceId, namespace)
  assert.deepEqual(
    link.map((item) => item.platformVersionId),
    [version],
  )
})

test('IC-003 并发相同节点仅一方持有，重复内容按实际版本登记且隔离工作空间', async (t) => {
  const env = await startApiHttpTestEnvironment({ batch: 'canvasframe', label: '派生并发', media: true })
  t.after(() => env.stop())
  const assets = await connectAssets(env)
  t.after(() => assets.disconnect())
  const c = await scenario(env, 'parallel')
  const { workspaceId, namespace } = c.group
  const first = await duringHold(env, c, async () => {
    const rows = await assets.assetsForProject(c.original.id, workspaceId, namespace)
    assert.equal(rows.length, 1)
    const ref = await assets.referenceFor(c.original.id, rows[0]!.id, workspaceId, namespace)
    assert.equal(ref?.state, 'pending_hold')
    const duplicate = await c.capture()
    assert.equal(duplicate.status, 412)
  })
  assert.equal(first.status, 200)
  assert.equal((await c.capture(2)).status, 200)
  const saved = await openCanvas(c.ctx, c.group, c.original.id)
  const digest = saved.document.media[1]!.sha256!
  assert.equal(saved.document.media[2]!.sha256, digest)
  const links = await assets.versionLinksBySha256(digest, workspaceId, namespace)
  assert.equal(links.length, 2)
  assert.deepEqual(await assets.versionLinksBySha256(digest, workspaceId, namespace + '-other'), [])
  assert.deepEqual(await assets.versionLinksBySha256(digest, workspaceId + '-other', namespace), [])
  for (const node of saved.document.nodes.slice(1)) {
    const version = node.metadata.derivedAssetVersionId
    const link = links.find((l) => l.platformVersionId === version)
    assert.ok(link)
    const ref = await assets.referenceFor(saved.id, link.assetId, workspaceId, namespace)
    assert.equal(ref?.state, 'active')
    assert.equal(ref?.versionLinkId, link.id)
    assert.equal(ref?.platformVersionId, version)
    assert.ok(env.platform.isHeld(link.platformVersionId, 'canvas-frame:' + saved.id + ':' + node.id))
  }
})

test('IC-003 旧版无显式引用的视频只从当前画布持有的版本取帧', async (t) => {
  const env = await startApiHttpTestEnvironment({ batch: 'canvasframe', label: '旧版取帧', media: true })
  t.after(() => env.stop())
  const { ctx, group, original, sourceRef, cookie } = await scenario(env, 'legacy')
  const document = structuredClone(original.document)
  delete document.nodes[0]!.metadata.assetReference
  const plain = await createCanvas(ctx, group, { name: '旧版', document })
  const capture = (id: string, expectedVersion: number) =>
    ctx.client.request(canvasPath(group, id) + '/media/frame', {
      cookie,
      method: 'POST',
      body: { expectedVersion, sourceNodeId: 'video', frame: 'current', currentTime: 0.75 },
    })
  assert.equal((await capture(plain.id, plain.version)).status, 422)
  const zip = await exportArchive(ctx, group, plain.id)
  const imported = await importArchive(ctx, group, zip.bytes)
  const before = await openCanvas(ctx, group, imported.canvases[0]!.id)
  assert.equal(before.document.nodes[0]!.metadata.assetReference, undefined)
  assert.equal((await capture(before.id, before.version)).status, 200)
  const saved = await openCanvas(ctx, group, before.id)
  assert.deepEqual(saved.document.nodes[0], before.document.nodes[0])
  const meta = saved.document.nodes[1]!.metadata
  const origin = meta.sourceAssetReference
  assert.ok(isRecord(origin))
  assert.equal(origin.versionId, sourceRef.versionId)
  assert.notEqual(origin.referenceId, sourceRef.referenceId)
  assert.ok(isRecord(meta.assetReference))
  assert.equal(meta.assetReference.versionId, meta.derivedAssetVersionId)
  assert.notEqual(meta.assetReference.versionId, origin.versionId)
})
