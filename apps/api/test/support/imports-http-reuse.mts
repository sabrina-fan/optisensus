import assert from 'node:assert/strict'
import type { TestSpace } from '@optisensus/database'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createSyntheticGroup, type SyntheticGroup } from './projects-http-flow.mts'
import { icArchive, icImageBytes } from './imports-archive-fixtures.mts'
import {
  assertMediaHeld,
  assetTablesInScope,
  confirmOkOf,
  confirmRequest,
  icSingleImageArchive,
  mediaByMember,
  preflightOkOf,
  preflightRequest,
  projectAssetsOf,
  readImportedMediaBytes,
  uploadCreateCount,
  type ImportView,
} from './imports-http-fixtures.mts'

type ReusedMedia = ImportView['report']['media'][number]
type ProjectAssets = Awaited<ReturnType<typeof projectAssetsOf>>

async function verifySharedReuseState(input: {
  ctx: PermissionContext
  space: TestSpace
  platform: AssetsPlatformStub
  group: SyntheticGroup
  first: ImportView
  second: ImportView
  media: ReusedMedia
  oldImage: ReusedMedia
  oldAssets: ProjectAssets
}): Promise<void> {
  const { ctx, space, platform, group, first, second, media, oldImage, oldAssets } = input
  const tables = await assetTablesInScope(space, group)
  assert.equal(tables.assets.length, 2)
  assert.equal(tables.links.length, 2)
  assert.equal(tables.references.length, 3)
  const holds = platform.activeHolds(oldImage.platformVersionId)
  assert.ok(holds.includes(`asset:${oldImage.assetId}`))
  assert.ok(holds.includes(`ref:${oldImage.referenceId}`))
  assert.ok(holds.includes(`ref:${media.referenceId}`))
  assert.deepEqual(await projectAssetsOf(ctx, group, first.project.id), oldAssets)
  const newAssets = await projectAssetsOf(ctx, group, second.project.id)
  assert.equal(newAssets.length, 1)
  assert.equal(newAssets[0]?.id, oldImage.assetId)
  assert.equal(newAssets[0]?.currentVersion?.versionId, oldImage.platformVersionId)
  const references = tables.references
  assert.equal(references.find((row) => row.id === oldImage.referenceId)?.state, 'active')
  assert.equal(references.find((row) => row.id === media.referenceId)?.state, 'active')
  await readImportedMediaBytes(ctx, group, first.project.id, oldImage)
  await readImportedMediaBytes(ctx, group, second.project.id, media)
}

export async function runSameScopeReuseScenario(
  ctx: PermissionContext,
  space: TestSpace,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'pl006-reuse', 'ic')
  const originalArchive = icArchive()
  const firstPreflight = preflightOkOf(await preflightRequest(ctx, group, originalArchive))
  const first = confirmOkOf(await confirmRequest(ctx, group, firstPreflight.id, originalArchive), false)
    .imports[0]!
  const oldImage = mediaByMember(first, 'projects/ic-project-1/files/image.png')
  const oldAssets = await projectAssetsOf(ctx, group, first.project.id)
  const uploadsBefore = uploadCreateCount(platform)
  const sharedArchive = icSingleImageArchive({
    projectId: 'ic-project-2',
    title: '共享素材历史工程',
    updatedAt: '2026-12-24T02:00:00.000Z',
  })
  const preflight = preflightOkOf(await preflightRequest(ctx, group, sharedArchive))
  assert.deepEqual(preflight.expectedWrites, {
    preflightRecords: 1,
    importRecords: 1,
    projects: 1,
    mediaFiles: 0,
    mediaBytes: 0,
    assetRecords: 0,
    assetVersions: 0,
    assetReferences: 1,
    uploads: 0,
    holds: 1,
    reusableAssetVersions: 1,
  })
  const second = confirmOkOf(await confirmRequest(ctx, group, preflight.id, sharedArchive), false).imports[0]!
  assert.notEqual(second.project.id, first.project.id)
  const media = second.report.media[0]!
  assert.equal(media.archiveMember, 'projects/ic-project-2/files/image.png')
  assert.equal(media.mimeType, 'image/png')
  assert.equal(media.sha256, oldImage.sha256)
  assert.equal(media.assetId, oldImage.assetId)
  assert.equal(media.versionLinkId, oldImage.versionLinkId)
  assert.equal(media.platformVersionId, oldImage.platformVersionId)
  assert.equal(media.reused, true)
  assert.notEqual(media.referenceId, oldImage.referenceId)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  await verifySharedReuseState({ ctx, space, platform, group, first, second, media, oldImage, oldAssets })
}

export async function runReuseTypeMismatchScenario(
  ctx: PermissionContext,
  space: TestSpace,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'pl006-type-mismatch', 'ic')
  const firstArchive = icSingleImageArchive({
    projectId: 'ic-type-1',
    title: '摘要相同第一版',
    updatedAt: '2026-12-24T04:00:00.000Z',
  })
  const firstPreflight = preflightOkOf(await preflightRequest(ctx, group, firstArchive))
  const first = confirmOkOf(await confirmRequest(ctx, group, firstPreflight.id, firstArchive), false)
    .imports[0]!
  const original = first.report.media[0]!
  const uploadsBefore = uploadCreateCount(platform)
  const secondArchive = icSingleImageArchive({
    projectId: 'ic-type-2',
    title: '摘要相同不同类型',
    updatedAt: '2026-12-24T04:10:00.000Z',
    imageBytes: icImageBytes(),
    imageMime: 'image/jpeg',
    imagePath: 'projects/ic-type-2/files/image.jpg',
  })
  const preflight = preflightOkOf(await preflightRequest(ctx, group, secondArchive))
  assert.equal(preflight.expectedWrites.reusableAssetVersions, 0)
  assert.equal(preflight.expectedWrites.uploads, 1)
  assert.equal(preflight.expectedWrites.assetRecords, 1)
  assert.equal(preflight.expectedWrites.assetVersions, 1)
  assert.equal(preflight.expectedWrites.mediaFiles, 1)
  assert.equal(preflight.expectedWrites.mediaBytes, 36)
  assert.equal(preflight.expectedWrites.holds, 2)
  const second = confirmOkOf(await confirmRequest(ctx, group, preflight.id, secondArchive), false).imports[0]!
  const media = second.report.media[0]!
  assert.equal(media.sha256, original.sha256)
  assert.equal(media.mimeType, 'image/jpeg')
  assert.notEqual(media.assetId, original.assetId)
  assert.notEqual(media.versionLinkId, original.versionLinkId)
  assert.notEqual(media.platformVersionId, original.platformVersionId)
  assert.equal(media.reused, false)
  assert.equal(uploadCreateCount(platform), uploadsBefore + 1)
  const tables = await assetTablesInScope(space, group)
  assert.equal(tables.assets.length, 2)
  assert.equal(tables.links.length, 2)
  assert.equal(tables.references.length, 2)
  assertMediaHeld(platform, media)
  await readImportedMediaBytes(ctx, group, first.project.id, original)
  await readImportedMediaBytes(ctx, group, second.project.id, media)
}
