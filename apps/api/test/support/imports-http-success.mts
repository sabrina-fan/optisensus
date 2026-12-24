import assert from 'node:assert/strict'
import type { TestSpace } from '@optisensus/database'
import { createSyntheticGroup } from './projects-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { cyArchive, icArchive, jmArchive, IC_IMAGE_PATH, sha256Hex } from './imports-archive-fixtures.mts'
import {
  assertImportResponseSafe,
  assertMediaHeld,
  assetTablesInScope,
  confirmOkOf,
  confirmRequest,
  getImportRequest,
  icSingleImageArchive,
  importRowsInScope,
  mediaByMember,
  preflightOkOf,
  preflightRequest,
  preflightRowById,
  projectAssetsOf,
  projectListOf,
  readImportedMediaBytes,
  uploadCreateCount,
  type ImportView,
  type PreflightView,
} from './imports-http-fixtures.mts'

type LegalSpec = {
  label: string
  workbench: 'ic' | 'cy' | 'jm'
  archive: Buffer
  fileName: string
  kind: string
  version: number
  media: number
  mediaBytes: number
  sourceId: string
  projectName: string
}

const LEGAL_SPECS: readonly LegalSpec[] = [
  {
    label: 'pl006-legal-ic',
    workbench: 'ic',
    archive: icArchive(),
    fileName: 'infinite-canvas-history.zip',
    kind: 'infinite-canvas',
    version: 3,
    media: 2,
    mediaBytes: 71,
    sourceId: 'ic-project-1',
    projectName: '历史画布工程',
  },
  {
    label: 'pl006-legal-cy',
    workbench: 'cy',
    archive: cyArchive(),
    fileName: 'cy-book-history.zip',
    kind: 'cy-book',
    version: 1,
    media: 3,
    mediaBytes: 85,
    sourceId: '历史图书工程',
    projectName: '历史图书工程',
  },
  {
    label: 'pl006-legal-jm',
    workbench: 'jm',
    archive: jmArchive(),
    fileName: 'jm-task-history.zip',
    kind: 'jm-task',
    version: 1,
    media: 6,
    mediaBytes: 166,
    sourceId: 'a1b2c3d4e5f6',
    projectName: '历史口播任务',
  },
]

function assertFirstPreflightWrites(preflight: PreflightView, spec: LegalSpec): void {
  assert.equal(preflight.format.kind, spec.kind)
  assert.equal(preflight.format.version, spec.version)
  assert.equal(preflight.archive.sha256, sha256Hex(spec.archive))
  assert.equal(preflight.archive.byteSize, spec.archive.length)
  assert.deepEqual(preflight.expectedWrites, {
    preflightRecords: 1,
    importRecords: 1,
    projects: 1,
    mediaFiles: spec.media,
    mediaBytes: spec.mediaBytes,
    assetRecords: spec.media,
    assetVersions: spec.media,
    assetReferences: spec.media,
    uploads: spec.media,
    holds: spec.media * 2,
    reusableAssetVersions: 0,
  })
}

async function verifyLegalFormat(
  input: { ctx: PermissionContext; space: TestSpace; platform: AssetsPlatformStub },
  group: SyntheticGroup,
  spec: LegalSpec,
): Promise<void> {
  const { ctx, space, platform } = input
  const uploadsBefore = uploadCreateCount(platform)
  const preflightResponse = await preflightRequest(ctx, group, spec.archive, {
    fileName: spec.fileName,
  })
  const preflight = preflightOkOf(preflightResponse)
  assertFirstPreflightWrites(preflight, spec)
  assertImportResponseSafe(preflightResponse, [group.namespace, group.workspaceId])
  const confirmResponse = await confirmRequest(ctx, group, preflight.id, spec.archive)
  const confirmed = confirmOkOf(confirmResponse, false)
  assertImportResponseSafe(confirmResponse, [group.namespace, group.workspaceId])
  assert.equal(confirmed.preflightId, preflight.id)
  const item = confirmed.imports[0]!
  assert.equal(item.project.name, spec.projectName)
  assert.equal(item.report.source.projectId, spec.sourceId)
  assert.equal(item.report.format.kind, spec.kind)
  assert.equal(item.report.media.length, spec.media)
  assert.equal(uploadCreateCount(platform), uploadsBefore + spec.media)
  const projects = await projectListOf(ctx, group)
  assert.deepEqual(
    projects.map((project) => ({ id: project.id, name: project.name })),
    [{ id: item.project.id, name: spec.projectName }],
  )
  const assets = await projectAssetsOf(ctx, group, item.project.id)
  assert.equal(assets.length, spec.media)
  for (const media of item.report.media) {
    assert.equal(media.reused, false)
    assertMediaHeld(platform, media)
    await readImportedMediaBytes(ctx, group, item.project.id, media)
  }
  const row = await preflightRowById(space, preflight.id)
  assert.equal(row?.status, 'completed')
  assert.equal(Number(row?.archiveByteSize), spec.archive.length)
  const imports = await importRowsInScope(space, group)
  assert.equal(imports.length, 1)
  assert.equal(imports[0]?.id, item.id)
  assert.equal(imports[0]?.sourceProjectId, spec.sourceId)
  assert.equal(imports[0]?.projectId, item.project.id)
}

export async function runThreeFormatsScenario(
  ctx: PermissionContext,
  space: TestSpace,
  platform: AssetsPlatformStub,
): Promise<void> {
  for (const spec of LEGAL_SPECS) {
    const group = await createSyntheticGroup(ctx, spec.label, spec.workbench)
    await verifyLegalFormat({ ctx, space, platform }, group, spec)
  }
}

export async function runIdempotencyScenario(
  ctx: PermissionContext,
  space: TestSpace,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'pl006-idem', 'ic')
  const archive = icArchive()
  const preflight = preflightOkOf(await preflightRequest(ctx, group, archive))
  const firstResponse = await confirmRequest(ctx, group, preflight.id, archive)
  const first = confirmOkOf(firstResponse, false).imports[0]!
  const uploadsAfterFirst = uploadCreateCount(platform)
  const assetsAfterFirst = await assetTablesInScope(space, group)
  const holdsAfterFirst = first.report.media.map((media) => platform.activeHolds(media.platformVersionId))
  const repeated = confirmOkOf(await confirmRequest(ctx, group, preflight.id, archive), true).imports[0]!
  assert.equal(repeated.id, first.id)
  assert.equal(repeated.project.id, first.project.id)
  assert.equal(uploadCreateCount(platform), uploadsAfterFirst)
  assert.deepEqual(await assetTablesInScope(space, group), assetsAfterFirst)
  assert.deepEqual(await importRowsInScope(space, group).then((rows) => rows.length), 1)
  assert.deepEqual(
    first.report.media.map((media) => platform.activeHolds(media.platformVersionId)),
    holdsAfterFirst,
  )
  const secondPreflightResponse = await preflightRequest(ctx, group, archive)
  const secondPreflight = preflightOkOf(secondPreflightResponse)
  assert.notEqual(secondPreflight.id, preflight.id)
  assert.equal(secondPreflight.expectedWrites.reusableAssetVersions, 2)
  assert.equal(secondPreflight.expectedWrites.uploads, 0)
  assert.equal(secondPreflight.expectedWrites.mediaFiles, 0)
  assert.equal(secondPreflight.expectedWrites.mediaBytes, 0)
  assert.equal(secondPreflight.expectedWrites.assetRecords, 0)
  assert.equal(secondPreflight.expectedWrites.assetVersions, 0)
  assert.equal(secondPreflight.expectedWrites.holds, 2)
  const secondResponse = await confirmRequest(ctx, group, secondPreflight.id, archive)
  const second = confirmOkOf(secondResponse, true).imports[0]!
  assert.equal(second.id, first.id)
  assert.equal(second.project.id, first.project.id)
  assert.equal(uploadCreateCount(platform), uploadsAfterFirst)
  assert.deepEqual(await assetTablesInScope(space, group), assetsAfterFirst)
  assert.equal((await preflightRowById(space, secondPreflight.id))?.status, 'completed')
  assert.equal((await importRowsInScope(space, group)).length, 1)
  const fetched = await getImportRequest(ctx, group, first.id)
  assert.equal(fetched.status, 200)
  const fetchedBody = fetched.body as { status?: string; import?: ImportView }
  assert.equal(fetchedBody.status, 'ok')
  assert.equal(fetchedBody.import?.id, first.id)
  assertImportResponseSafe(fetched, [group.namespace, group.workspaceId])
  assert.equal((await getImportRequest(ctx, group, 'imp_missing')).status, 404)
}

export async function runVersionConflictScenario(
  ctx: PermissionContext,
  space: TestSpace,
  platform: AssetsPlatformStub,
): Promise<void> {
  const group = await createSyntheticGroup(ctx, 'pl006-conflict', 'ic')
  const archive = icArchive()
  const firstPreflight = preflightOkOf(await preflightRequest(ctx, group, archive))
  const first = confirmOkOf(await confirmRequest(ctx, group, firstPreflight.id, archive), false).imports[0]!
  const beforeAssets = await assetTablesInScope(space, group)
  const uploadsBefore = uploadCreateCount(platform)
  const conflictArchive = icSingleImageArchive({
    projectId: 'ic-project-1',
    title: '冲突画布工程',
    updatedAt: '2026-12-23T04:55:05.536Z',
  })
  const conflictPreflight = preflightOkOf(await preflightRequest(ctx, group, conflictArchive))
  assert.equal(conflictPreflight.projects[0]?.sourceVersion, first.report.source.version)
  assert.notEqual(conflictPreflight.projects[0]?.sourceDigest, first.report.source.digest)
  const conflictResponse = await confirmRequest(ctx, group, conflictPreflight.id, conflictArchive)
  assert.equal(conflictResponse.status, 409, conflictResponse.text)
  const conflictBody = conflictResponse.body as {
    code?: string
    conflicts?: {
      sourceProjectId: string
      sourceVersion: string
      existingImportId: string
      existingProjectId: string
    }[]
  }
  assert.equal(conflictBody.code, 'IMPORT_SOURCE_CONFLICT')
  assert.deepEqual(conflictBody.conflicts, [
    {
      sourceProjectId: 'ic-project-1',
      sourceVersion: first.report.source.version,
      existingImportId: first.id,
      existingProjectId: first.project.id,
    },
  ])
  assertImportResponseSafe(conflictResponse, [group.namespace, group.workspaceId])
  assert.equal((await projectListOf(ctx, group)).length, 1)
  assert.equal((await importRowsInScope(space, group)).length, 1)
  assert.deepEqual(await assetTablesInScope(space, group), beforeAssets)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  assert.equal((await preflightRowById(space, conflictPreflight.id))?.status, 'pending')
  await verifyNewVersionReuse(ctx, space, platform, group, first)
}

async function verifyNewVersionReuse(
  ctx: PermissionContext,
  space: TestSpace,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  first: ImportView,
): Promise<void> {
  const uploadsBefore = uploadCreateCount(platform)
  const beforeAssets = await assetTablesInScope(space, group)
  const oldImage = mediaByMember(first, IC_IMAGE_PATH)
  const beforeOldAssets = await projectAssetsOf(ctx, group, first.project.id)
  const newArchive = icSingleImageArchive({
    projectId: 'ic-project-1',
    title: '历史画布工程 新版本',
    updatedAt: '2026-12-24T03:00:00.000Z',
  })
  const preflight = preflightOkOf(await preflightRequest(ctx, group, newArchive))
  assert.equal(preflight.expectedWrites.reusableAssetVersions, 1)
  assert.equal(preflight.expectedWrites.uploads, 0)
  assert.equal(preflight.expectedWrites.mediaFiles, 0)
  assert.equal(preflight.expectedWrites.mediaBytes, 0)
  assert.equal(preflight.expectedWrites.assetRecords, 0)
  assert.equal(preflight.expectedWrites.assetVersions, 0)
  assert.equal(preflight.expectedWrites.assetReferences, 1)
  assert.equal(preflight.expectedWrites.holds, 1)
  const second = confirmOkOf(await confirmRequest(ctx, group, preflight.id, newArchive), false).imports[0]!
  assert.notEqual(second.id, first.id)
  assert.notEqual(second.project.id, first.project.id)
  assert.equal(second.report.source.projectId, first.report.source.projectId)
  assert.notEqual(second.report.source.version, first.report.source.version)
  const image = second.report.media[0]!
  assert.equal(image.reused, true)
  assert.equal(image.assetId, oldImage.assetId)
  assert.equal(image.versionLinkId, oldImage.versionLinkId)
  assert.equal(image.platformVersionId, oldImage.platformVersionId)
  assert.notEqual(image.referenceId, oldImage.referenceId)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  const afterAssets = await assetTablesInScope(space, group)
  assert.equal(afterAssets.assets.length, beforeAssets.assets.length)
  assert.equal(afterAssets.links.length, beforeAssets.links.length)
  assert.equal(afterAssets.references.length, beforeAssets.references.length + 1)
  const oldHolds = platform.activeHolds(oldImage.platformVersionId)
  assert.ok(oldHolds.includes(`asset:${oldImage.assetId}`))
  assert.ok(oldHolds.includes(`ref:${oldImage.referenceId}`))
  assert.ok(oldHolds.includes(`ref:${image.referenceId}`))
  assert.deepEqual(await projectAssetsOf(ctx, group, first.project.id), beforeOldAssets)
  assert.equal((await projectListOf(ctx, group)).length, 2)
  assert.equal((await importRowsInScope(space, group)).length, 2)
  await readImportedMediaBytes(ctx, group, first.project.id, oldImage)
  await readImportedMediaBytes(ctx, group, second.project.id, image)
  const oldReference = afterAssets.references.find((row) => row.id === oldImage.referenceId)
  assert.equal(oldReference?.state, 'active')
  assert.equal(oldReference?.projectId, first.project.id)
}
