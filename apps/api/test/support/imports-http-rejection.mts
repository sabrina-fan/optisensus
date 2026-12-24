import assert from 'node:assert/strict'
import type { TestSpace } from '@optisensus/database'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createSyntheticGroup, type SyntheticGroup } from './projects-http-flow.mts'
import {
  cyArchive,
  icArchive,
  icAssetBundleArchive,
  icImageBytes,
  icManifest,
  icSymlinkArchive,
  icTraversalArchive,
  icVideoBytes,
  jmArchive,
  unsupportedArchive,
  IC_IMAGE_PATH,
  IC_VIDEO_PATH,
} from './imports-archive-fixtures.mts'
import { buildZip } from './imports-zip-builder.mts'
import {
  assetTablesInScope,
  confirmOkOf,
  confirmRequest,
  errorCodesOf,
  icSingleImageArchive,
  importRowsInScope,
  preflightOkOf,
  preflightRequest,
  preflightRowById,
  preflightRowsInScope,
  projectListOf,
  rejectedReportOf,
  uploadCreateCount,
} from './imports-http-fixtures.mts'

type Scenario = { ctx: PermissionContext; space: TestSpace; platform: AssetsPlatformStub }

function corruptMemberArchive(): Buffer {
  return buildZip([
    { name: 'projects.json', data: JSON.stringify(icManifest()) },
    { name: IC_IMAGE_PATH, data: icImageBytes(), corruptCrc: true },
    { name: IC_VIDEO_PATH, data: icVideoBytes() },
  ])
}

async function assertNoWritesInGroup(input: Scenario, group: SyntheticGroup): Promise<void> {
  assert.equal((await projectListOf(input.ctx, group)).length, 0)
  assert.equal((await preflightRowsInScope(input.space, group)).length, 0)
  assert.equal((await importRowsInScope(input.space, group)).length, 0)
  const tables = await assetTablesInScope(input.space, group)
  assert.equal(tables.assets.length + tables.links.length + tables.references.length, 0)
}

async function verifyIcDamagedArchives(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const missing = rejectedReportOf(await preflightRequest(ctx, group, icArchive({ omit: [IC_IMAGE_PATH] })))
  assert.ok(errorCodesOf(missing).includes('MISSING_MEDIA'))
  assert.ok(missing.missingMedia.some((entry) => entry.expectedPath === IC_IMAGE_PATH))
  assert.ok(
    missing.findings.some(
      (finding) => finding.location === 'projects.json#projects[0].project.nodes[0].metadata.storageKey',
    ),
  )
  const traversal = rejectedReportOf(await preflightRequest(ctx, group, icTraversalArchive()))
  assert.ok(errorCodesOf(traversal).includes('PATH_TRAVERSAL'))
  assert.ok(traversal.findings.some((finding) => finding.location === 'member:../escape.txt'))
  assert.ok(traversal.damagedMembers.some((member) => member.path === '../escape.txt'))
  const symlink = rejectedReportOf(await preflightRequest(ctx, group, icSymlinkArchive()))
  assert.ok(errorCodesOf(symlink).includes('SYMLINK_MEMBER'))
  assert.ok(symlink.damagedMembers.some((member) => member.path.endsWith('/link.png')))
  const corrupt = rejectedReportOf(await preflightRequest(ctx, group, corruptMemberArchive()))
  assert.ok(errorCodesOf(corrupt).includes('MEMBER_CRC_MISMATCH'))
  assert.ok(corrupt.damagedMembers.some((member) => member.path === IC_IMAGE_PATH))
  const truncated = rejectedReportOf(await preflightRequest(ctx, group, icArchive().subarray(0, 80)))
  assert.ok(errorCodesOf(truncated).includes('ARCHIVE_TRUNCATED'))
  const badJson = rejectedReportOf(
    await preflightRequest(ctx, group, buildZip([{ name: 'projects.json', data: '{bad' }])),
  )
  assert.ok(errorCodesOf(badJson).includes('MANIFEST_INVALID_JSON'))
}

async function verifyIcDigestAndFormatRejections(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<void> {
  const wrongSha = rejectedReportOf(
    await preflightRequest(ctx, group, icArchive(), { archiveSha256: 'f'.repeat(64) }),
  )
  assert.ok(errorCodesOf(wrongSha).includes('ARCHIVE_DIGEST_MISMATCH'))
  assert.ok(wrongSha.findings.some((finding) => finding.location === 'archive'))
  const memberDigest = rejectedReportOf(
    await preflightRequest(ctx, group, icArchive({ fileDigest: '0'.repeat(64) })),
  )
  assert.ok(errorCodesOf(memberDigest).includes('MEDIA_DIGEST_MISMATCH'))
  assert.ok(
    memberDigest.digestMismatches.some(
      (entry) =>
        entry.path === IC_IMAGE_PATH && entry.location === 'projects.json#projects[0].files[0].sha256',
    ),
  )
  const version = rejectedReportOf(await preflightRequest(ctx, group, icArchive({ version: 2 })))
  assert.ok(errorCodesOf(version).includes('UNSUPPORTED_VERSION'))
  assert.ok(version.findings.some((finding) => finding.location === 'projects.json#version'))
  const unsupported = rejectedReportOf(await preflightRequest(ctx, group, unsupportedArchive()))
  assert.ok(errorCodesOf(unsupported).includes('UNSUPPORTED_FORMAT'))
  const assetBundle = rejectedReportOf(await preflightRequest(ctx, group, icAssetBundleArchive()))
  assert.ok(errorCodesOf(assetBundle).includes('UNSUPPORTED_FORMAT'))
  assert.ok(assetBundle.findings.some((finding) => finding.location === 'assets.json#app'))
}

async function verifyOtherWorkbenchRejections(
  ctx: PermissionContext,
  cyGroup: SyntheticGroup,
  jmGroup: SyntheticGroup,
): Promise<void> {
  const mismatch = rejectedReportOf(await preflightRequest(ctx, cyGroup, icArchive()))
  assert.ok(errorCodesOf(mismatch).includes('FORMAT_WORKBENCH_MISMATCH'))
  const cyMissing = rejectedReportOf(await preflightRequest(ctx, cyGroup, cyArchive({ audioMember: false })))
  assert.ok(cyMissing.missingMedia.some((entry) => entry.expectedPath === 'project/public/audio'))
  const jmMissing = rejectedReportOf(
    await preflightRequest(ctx, jmGroup, jmArchive({ omit: ['人物参考.mp4'] })),
  )
  assert.ok(jmMissing.missingMedia.some((entry) => entry.expectedPath === '人物参考.mp4'))
}

export async function runRejectedArchivesScenario(input: Scenario): Promise<void> {
  const { ctx, platform } = input
  const icGroup = await createSyntheticGroup(ctx, 'pl006-reject-ic', 'ic')
  const cyGroup = await createSyntheticGroup(ctx, 'pl006-reject-cy', 'cy')
  const jmGroup = await createSyntheticGroup(ctx, 'pl006-reject-jm', 'jm')
  const uploadsBefore = uploadCreateCount(platform)
  await verifyIcDamagedArchives(ctx, icGroup)
  await verifyIcDigestAndFormatRejections(ctx, icGroup)
  await verifyOtherWorkbenchRejections(ctx, cyGroup, jmGroup)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  for (const group of [icGroup, cyGroup, jmGroup]) await assertNoWritesInGroup(input, group)
}

export async function runConfirmMismatchScenario(input: Scenario): Promise<void> {
  const { ctx, space, platform } = input
  const group = await createSyntheticGroup(ctx, 'pl006-mismatch', 'ic')
  const archive = icArchive()
  const preflight = preflightOkOf(await preflightRequest(ctx, group, archive))
  const uploadsBefore = uploadCreateCount(platform)
  const otherArchive = icSingleImageArchive({
    projectId: 'ic-other',
    title: '另一工程',
    updatedAt: '2026-12-24T08:00:00.000Z',
  })
  const wrongArchive = await confirmRequest(ctx, group, preflight.id, otherArchive)
  assert.equal(wrongArchive.status, 409, wrongArchive.text)
  assert.equal((wrongArchive.body as { code?: string }).code, 'IMPORT_PREFLIGHT_MISMATCH')
  const wrongSha = await confirmRequest(ctx, group, preflight.id, archive, {
    archiveSha256: '1'.repeat(64),
  })
  assert.equal(wrongSha.status, 409, wrongSha.text)
  assert.equal((wrongSha.body as { code?: string }).code, 'IMPORT_PREFLIGHT_MISMATCH')
  assert.equal((await preflightRowById(space, preflight.id))?.status, 'pending')
  assert.equal((await projectListOf(ctx, group)).length, 0)
  assert.equal((await importRowsInScope(space, group)).length, 0)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  const unknown = await confirmRequest(ctx, group, 'ipf_missing', archive)
  assert.equal(unknown.status, 404)
  assert.equal((unknown.body as { code?: string }).code, 'IMPORT_PREFLIGHT_NOT_FOUND')
  const confirmed = confirmOkOf(
    await confirmRequest(ctx, group, preflight.id, archive, {
      archiveSha256: preflight.archive.sha256,
    }),
    false,
  )
  assert.equal(confirmed.preflightId, preflight.id)
  assert.equal(uploadCreateCount(platform), uploadsBefore + 2)
  const row = await preflightRowById(space, preflight.id)
  assert.equal(row?.status, 'completed')
  assert.equal((await importRowsInScope(space, group)).length, 1)
}
