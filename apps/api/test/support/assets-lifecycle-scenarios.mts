import assert from 'node:assert/strict'
import {
  assertNoAssetLeak,
  assetsPath,
  createGroupProject,
  getAssetDetail,
  listProjectAssets,
  readGrantBytes,
  referenceOf,
  requestReadGrant,
  syntheticPng,
  uploadNewAsset,
  type AssetReferenceView,
} from './assets-http-flow.mts'
import { forbiddenTexts, type AssetScenario, type UploadedAsset } from './assets-http-scenarios.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'

export type LifecycleScenario = {
  ctx: AssetScenario['ctx']
  platform: AssetsPlatformStub
  group: SyntheticGroup
  project1: ProjectIdentity
  project2: ProjectIdentity
  project3: ProjectIdentity
}

export async function prepareLifecycle(base: AssetScenario): Promise<LifecycleScenario> {
  const project1 = base.project
  const project2 = await createGroupProject(base.ctx, base.group, '补登项目')
  const project3 = await createGroupProject(base.ctx, base.group, '协作项目')
  return {
    ctx: base.ctx,
    platform: base.platform,
    group: base.group,
    project1,
    project2,
    project3,
  }
}

export async function deleteAssetKeepsReference(s: LifecycleScenario): Promise<UploadedAsset> {
  const deleted = await uploadNewAsset(s.ctx, s.group, s.project1, {
    fileName: '待删除.png',
    bytes: syntheticPng(21),
    name: '待删除素材',
    category: 'image',
    purpose: 'reference',
  })
  const deleteResponse = await s.ctx.client.request(
    `${assetsPath(s.group, s.project1.id)}/${deleted.asset.id}`,
    { method: 'DELETE', cookie: s.group.account.cookie },
  )
  assert.equal(deleteResponse.status, 200)
  assertNoAssetLeak(deleteResponse, forbiddenTexts(s.group))
  const listed = await listProjectAssets(s.ctx, s.group, s.project1)
  assert.equal(
    (listed.body as { assets: { id: string }[] }).assets.some((asset) => asset.id === deleted.asset.id),
    false,
  )
  const holds = s.platform.activeHolds(deleted.version.versionId)
  assert.ok(!holds.some((holder) => holder.startsWith('asset:')))
  assert.ok(holds.some((holder) => holder.startsWith('ref:')))
  const readDeleted = await requestReadGrant(
    s.ctx,
    s.group,
    s.project1,
    deleted.asset.id,
    deleted.version.versionId,
  )
  assert.deepEqual((await readGrantBytes(readDeleted)).bytes, deleted.bytes)
  return deleted
}

export async function outboxFailureReconciles(s: LifecycleScenario): Promise<void> {
  const outboxAsset = await uploadNewAsset(s.ctx, s.group, s.project1, {
    fileName: '补偿释放.png',
    bytes: syntheticPng(22),
    name: '补偿释放',
    category: 'image',
    purpose: 'reference',
  })
  const libraryHolder = s.platform
    .activeHolds(outboxAsset.version.versionId)
    .find((holder) => holder.startsWith('asset:'))
  assert.ok(libraryHolder)
  s.platform.failNext('release')
  const deleteWithFault = await s.ctx.client.request(
    `${assetsPath(s.group, s.project1.id)}/${outboxAsset.asset.id}`,
    { method: 'DELETE', cookie: s.group.account.cookie },
  )
  assert.equal(deleteWithFault.status, 200)
  assert.ok(s.platform.isHeld(outboxAsset.version.versionId, libraryHolder))
  const reconcileOutbox = await s.ctx.client.request(`${assetsPath(s.group, s.project1.id)}/reconcile`, {
    method: 'POST',
    cookie: s.group.account.cookie,
  })
  assert.equal(reconcileOutbox.status, 200)
  assert.ok(!s.platform.isHeld(outboxAsset.version.versionId, libraryHolder))
  const refHolder = s.platform
    .activeHolds(outboxAsset.version.versionId)
    .find((holder) => holder.startsWith('ref:'))
  assert.ok(refHolder && s.platform.isHeld(outboxAsset.version.versionId, refHolder))
}

export async function attachOnlineShared(
  s: LifecycleScenario,
): Promise<{ shared: UploadedAsset; onlineRef: AssetReferenceView }> {
  const shared = await uploadNewAsset(s.ctx, s.group, s.project1, {
    fileName: '离线补登.png',
    bytes: syntheticPng(23),
    name: '离线补登',
    category: 'image',
    purpose: 'reference',
  })
  const attachOnline = await s.ctx.client.request(
    `${assetsPath(s.group, s.project3.id)}/${shared.asset.id}/references`,
    { method: 'POST', cookie: s.group.account.cookie, body: {} },
  )
  assert.equal(attachOnline.status, 201)
  const onlineRef = referenceOf(attachOnline, 201)
  assert.equal(onlineRef.state, 'active')
  assert.equal(onlineRef.publishable, true)
  assert.ok(s.platform.activeHolds(shared.version.versionId).includes(`ref:${onlineRef.id}`))
  const project3List = await listProjectAssets(s.ctx, s.group, s.project3)
  assert.ok(
    (project3List.body as { assets: { id: string }[] }).assets.some((asset) => asset.id === shared.asset.id),
  )
  const project3Read = await requestReadGrant(
    s.ctx,
    s.group,
    s.project3,
    shared.asset.id,
    shared.version.versionId,
  )
  assert.deepEqual((await readGrantBytes(project3Read)).bytes, shared.bytes)
  return { shared, onlineRef }
}

export async function attachOfflinePending(
  s: LifecycleScenario,
  shared: UploadedAsset,
): Promise<AssetReferenceView> {
  s.platform.failNext('hold')
  const attachOffline = await s.ctx.client.request(
    `${assetsPath(s.group, s.project2.id)}/${shared.asset.id}/references`,
    { method: 'POST', cookie: s.group.account.cookie, body: {} },
  )
  assert.equal(attachOffline.status, 202)
  assertNoAssetLeak(attachOffline, forbiddenTexts(s.group))
  const pendingRef = referenceOf(attachOffline, 202)
  assert.equal(pendingRef.state, 'pending_hold')
  assert.equal(pendingRef.publishable, false)
  assert.ok(!s.platform.activeHolds(shared.version.versionId).includes(`ref:${pendingRef.id}`))
  s.platform.failNext('hold')
  const stillOffline = await s.ctx.client.request(
    `${assetsPath(s.group, s.project2.id)}/${shared.asset.id}/references/${pendingRef.id}/reconcile`,
    { method: 'POST', cookie: s.group.account.cookie },
  )
  assert.equal(stillOffline.status, 503)
  assert.equal((stillOffline.body as { code: string }).code, 'PLATFORM_UNAVAILABLE')
  return pendingRef
}

export async function cleanupAndReselect(
  s: LifecycleScenario,
  state: { shared: UploadedAsset; onlineRef: AssetReferenceView; pendingRef: AssetReferenceView },
): Promise<void> {
  const { shared, onlineRef, pendingRef } = state
  const detachPrimary = await s.ctx.client.request(
    `${assetsPath(s.group, s.project1.id)}/${shared.asset.id}/references/${shared.reference.id}`,
    { method: 'DELETE', cookie: s.group.account.cookie },
  )
  assert.equal(detachPrimary.status, 200)
  const detachPeer = await s.ctx.client.request(
    `${assetsPath(s.group, s.project3.id)}/${shared.asset.id}/references/${onlineRef.id}`,
    { method: 'DELETE', cookie: s.group.account.cookie },
  )
  assert.equal(detachPeer.status, 200)
  const deleteShared = await s.ctx.client.request(
    `${assetsPath(s.group, s.project1.id)}/${shared.asset.id}`,
    { method: 'DELETE', cookie: s.group.account.cookie },
  )
  assert.equal(deleteShared.status, 200)
  assert.deepEqual(s.platform.activeHolds(shared.version.versionId), [])
  assert.equal(s.platform.markPendingDelete(shared.version.versionId), true)
  const reconcileUnavailable = await s.ctx.client.request(
    `${assetsPath(s.group, s.project2.id)}/${shared.asset.id}/references/${pendingRef.id}/reconcile`,
    { method: 'POST', cookie: s.group.account.cookie },
  )
  assert.equal(reconcileUnavailable.status, 409)
  const body = reconcileUnavailable.body as { code: string; message: string }
  assert.equal(body.code, 'REFERENCE_NEEDS_RESELECT')
  assert.match(body.message, /重新选择或上传/u)
  assertNoAssetLeak(reconcileUnavailable, forbiddenTexts(s.group))
  const detailPending = await getAssetDetail(s.ctx, s.group, s.project2, shared.asset.id)
  assert.equal(detailPending.status, 200)
  const detailBody = detailPending.body as {
    asset: { reference: { state: string; publishable: boolean; versionId: string } }
  }
  assert.equal(detailBody.asset.reference.state, 'needs_reselect')
  assert.equal(detailBody.asset.reference.publishable, false)
  assert.equal(detailBody.asset.reference.versionId, shared.version.versionId)
}

export async function unaffectedAssetReadable(s: LifecycleScenario): Promise<void> {
  const unaffected = await uploadNewAsset(s.ctx, s.group, s.project1, {
    fileName: '未被误删.png',
    bytes: syntheticPng(24),
    name: '未被误删',
    category: 'image',
    purpose: 'output',
  })
  const unaffectedRead = await requestReadGrant(
    s.ctx,
    s.group,
    s.project1,
    unaffected.asset.id,
    unaffected.version.versionId,
  )
  assert.deepEqual((await readGrantBytes(unaffectedRead)).bytes, unaffected.bytes)
}
