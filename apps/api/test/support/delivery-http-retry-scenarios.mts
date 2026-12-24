import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import { getAssetDetail, syntheticPng, uploadNewAsset } from './assets-http-flow.mts'
import {
  assertDeliverySafe,
  assertManifestConsistent,
  createArchive,
  deliveryItemSpec,
  deliveryPath,
  fetchGrant,
  issueDownloadGrant,
  platformCounts,
  sha256Hex,
  type DeliveryArchiveView,
  type DeliveryItemSpec,
} from './delivery-http-flow.mts'

type OldReference = {
  assetId: string
  versionId: string
  holds: string[]
}

type PartialFixture = {
  group: SyntheticGroup
  project: ProjectIdentity
  specs: DeliveryItemSpec[]
  failed: DeliveryArchiveView
}

async function seedOldReference(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: { group: SyntheticGroup; project: ProjectIdentity },
): Promise<OldReference> {
  const oldAsset = await uploadNewAsset(ctx, fixture.group, fixture.project, {
    fileName: '旧引用.png',
    bytes: syntheticPng(33, 24),
    name: '旧引用素材',
    category: 'image',
    purpose: 'reference',
  })
  const versionId = oldAsset.version.versionId
  const holds = platform.activeHolds(versionId)
  assert.equal(holds.length, 2)
  const detailBefore = await getAssetDetail(ctx, fixture.group, fixture.project, oldAsset.asset.id)
  assert.equal(detailBefore.status, 200)
  const detailBeforeBody = detailBefore.body as {
    asset: { reference: { state: string; versionId: string; versionIdAlias?: string } }
  }
  assert.equal(detailBeforeBody.asset.reference.state, 'active')
  assert.equal(detailBeforeBody.asset.reference.versionId, versionId)
  return { assetId: oldAsset.asset.id, versionId, holds }
}

async function createPartialFixture(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: { group: SyntheticGroup; project: ProjectIdentity; specs: DeliveryItemSpec[] },
): Promise<PartialFixture> {
  const countsBeforeCreate = platformCounts(platform)
  platform.failNext('complete')
  const failed = await createArchive(ctx, fixture.group, fixture.project, fixture.specs, {
    archiveDate: '2026-12-21',
  })
  assert.equal(failed.status, 'partial_failure')
  assert.equal(failed.manifest, null)
  assert.equal(failed.manifestSha256, null)
  assert.equal(failed.generatedAt, null)
  assert.equal(failed.itemCount, 2)
  assert.equal(failed.uploadedCount, 1)
  const failedFirst = failed.items[0]!
  const uploadedSecond = failed.items[1]!
  assert.equal(failedFirst.status, 'failed')
  assert.equal(failedFirst.attempts, 1)
  assert.equal(failedFirst.versionId, null)
  assert.ok(failedFirst.lastErrorCode)
  assert.equal(uploadedSecond.status, 'uploaded')
  assert.equal(uploadedSecond.attempts, 1)
  assert.ok(uploadedSecond.versionId)
  const countsAfterCreate = platformCounts(platform)
  assert.equal(countsAfterCreate.uploadCreates - countsBeforeCreate.uploadCreates, 2)
  assert.equal(countsAfterCreate.completes - countsBeforeCreate.completes, 2)
  assert.equal(countsAfterCreate.holds - countsBeforeCreate.holds, 1)
  return { ...fixture, failed }
}

async function verifyIncompleteBlocked(ctx: PermissionContext, fixture: PartialFixture): Promise<void> {
  const { group, project, failed } = fixture
  const failedFirst = failed.items[0]!
  const incompleteManifest = await ctx.client.request(
    `${deliveryPath(group, project.id)}/${failed.id}/manifest`,
    { cookie: group.account.cookie },
  )
  assert.equal(incompleteManifest.status, 409)
  assert.equal((incompleteManifest.body as { code: string }).code, 'DELIVERY_ARCHIVE_INCOMPLETE')
  const incompleteGrant = await ctx.client.request(
    `${deliveryPath(group, project.id)}/${failed.id}/items/${failedFirst.id}/download-grants`,
    { method: 'POST', cookie: group.account.cookie, body: {} },
  )
  assert.equal(incompleteGrant.status, 409)
  assert.equal((incompleteGrant.body as { code: string }).code, 'DELIVERY_ARCHIVE_INCOMPLETE')
}

async function requestRetry(
  ctx: PermissionContext,
  fixture: { group: SyntheticGroup; project: ProjectIdentity },
  archiveId: string,
): Promise<{ status: string; archive: DeliveryArchiveView; retriedItemKeys: string[] }> {
  const response = await ctx.client.request(
    `${deliveryPath(fixture.group, fixture.project.id)}/${archiveId}/retry`,
    { method: 'POST', cookie: fixture.group.account.cookie, body: {} },
  )
  assert.equal(response.status, 200, response.text)
  assertDeliverySafe(response, fixture.group)
  return response.body as { status: string; archive: DeliveryArchiveView; retriedItemKeys: string[] }
}

async function verifyFirstRetry(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: PartialFixture,
): Promise<DeliveryArchiveView> {
  const beforeRetry = platformCounts(platform)
  const retriedBody = await requestRetry(ctx, fixture, fixture.failed.id)
  assert.equal(retriedBody.status, 'ok')
  assert.deepEqual(retriedBody.retriedItemKeys, ['canvas-main'])
  const complete = retriedBody.archive
  assert.equal(complete.status, 'complete')
  assertManifestConsistent(complete)
  const completeFirst = complete.items[0]!
  const completeSecond = complete.items[1]!
  assert.equal(completeFirst.status, 'uploaded')
  assert.equal(completeFirst.attempts, 2)
  assert.ok(completeFirst.versionId)
  assert.equal(completeSecond.status, 'uploaded')
  assert.equal(completeSecond.attempts, 1)
  assert.equal(completeSecond.versionId, fixture.failed.items[1]!.versionId)
  const countsAfterRetry = platformCounts(platform)
  assert.equal(countsAfterRetry.uploadCreates - beforeRetry.uploadCreates, 1)
  assert.equal(countsAfterRetry.completes - beforeRetry.completes, 1)
  assert.equal(countsAfterRetry.holds - beforeRetry.holds, 1)
  return complete
}

async function verifyRepeatRetry(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: PartialFixture,
  complete: DeliveryArchiveView,
): Promise<void> {
  const beforeSecondRetry = platformCounts(platform)
  const repeatBody = await requestRetry(ctx, fixture, fixture.failed.id)
  assert.deepEqual(repeatBody.retriedItemKeys, [])
  assert.deepEqual(repeatBody.archive, complete)
  assert.deepEqual(platformCounts(platform), beforeSecondRetry)
}

async function verifyManifestAndDownloads(
  ctx: PermissionContext,
  fixture: PartialFixture,
  complete: DeliveryArchiveView,
): Promise<void> {
  const { group, project, specs, failed } = fixture
  const manifestAgain = await ctx.client.request(`${deliveryPath(group, project.id)}/${failed.id}/manifest`, {
    cookie: group.account.cookie,
  })
  assert.equal(manifestAgain.status, 200)
  const manifestBody = manifestAgain.body as { manifest: unknown; manifestSha256: string }
  assert.equal(manifestBody.manifestSha256, complete.manifestSha256)
  assert.deepEqual(manifestBody.manifest, complete.manifest)
  for (const [index, item] of complete.items.entries()) {
    const spec = specs[index]!
    const { grant } = await issueDownloadGrant(ctx, group, project, complete.id, item.id)
    const downloaded = await fetchGrant(grant)
    assert.equal(downloaded.status, 200)
    assert.deepEqual(downloaded.bytes, spec.bytes)
    assert.equal(sha256Hex(downloaded.bytes), complete.manifest!.items[index]!.sha256)
  }
}

async function verifyOldReference(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  fixture: PartialFixture,
  oldRef: OldReference,
): Promise<void> {
  assert.deepEqual(platform.activeHolds(oldRef.versionId), oldRef.holds)
  assert.equal(platform.version(oldRef.versionId)?.status, 'ready')
  const detailAfter = await getAssetDetail(ctx, fixture.group, fixture.project, oldRef.assetId)
  assert.equal(detailAfter.status, 200)
  const detailAfterBody = detailAfter.body as {
    asset: { reference: { state: string; versionId: string } }
  }
  assert.equal(detailAfterBody.asset.reference.state, 'active')
  assert.equal(detailAfterBody.asset.reference.versionId, oldRef.versionId)
}

export async function runPartialRetryScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'sh007-partial', 'ic')
  const project = await createNamedProject(ctx, group, 'SH-007 补传项目')
  const oldRef = await seedOldReference(ctx, platform, { group, project })
  const specs = [
    deliveryItemSpec('canvas-main', 'canvas', 41, 'image/png'),
    deliveryItemSpec('media-main', 'media', 42, 'image/png'),
  ]
  const fixture = await createPartialFixture(ctx, platform, { group, project, specs })
  await verifyIncompleteBlocked(ctx, fixture)
  const complete = await verifyFirstRetry(ctx, platform, fixture)
  await verifyRepeatRetry(ctx, platform, fixture, complete)
  await verifyManifestAndDownloads(ctx, fixture, complete)
  await verifyOldReference(ctx, platform, fixture, oldRef)
}
