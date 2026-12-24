import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  assertNoAssetLeak,
  assetsPath,
  completeAssetUpload,
  getAssetDetail,
  listProjectAssets,
  putPart,
  readGrantBytes,
  referenceOf,
  requestReadGrant,
  sha256Hex,
  splitParts,
  startAssetUpload,
  syntheticPng,
  uploadNewAsset,
  uploadTicketOf,
  type AssetReferenceView,
  type AssetVersionView,
  type AssetView,
} from './assets-http-flow.mts'
import type { ProjectIdentity, SyntheticGroup } from './projects-http-flow.mts'

export type AssetTestContext = FlowContext & { assetsPlatform: AssetsPlatformStub }

export type AssetScenario = {
  ctx: AssetTestContext
  platform: AssetsPlatformStub
  group: SyntheticGroup
  project: ProjectIdentity
}

export type UploadedAsset = Awaited<ReturnType<typeof uploadNewAsset>>

export function forbiddenTexts(group: SyntheticGroup, extra: readonly string[] = []): string[] {
  return [group.namespace, group.workspaceId, group.account.userId, ...extra]
}

export async function startResumedUpload(s: AssetScenario): Promise<{
  ticket: Awaited<ReturnType<typeof startAssetUpload>>['ticket']
  bytes1: Buffer
  sha1: string
}> {
  const bytes1 = syntheticPng(1)
  const { response: startResponse, ticket } = await startAssetUpload(s.ctx, s.group, s.project, {
    fileName: '同名素材.png',
    contentType: 'image/png',
    byteSize: bytes1.length,
  })
  assertNoAssetLeak(startResponse, forbiddenTexts(s.group))
  const firstUrl = ticket.uploadGrant.url
  const parts1 = splitParts(bytes1, ticket.partSizeBytes)
  const firstPart = await putPart(firstUrl, 1, parts1[0]!, 'image/png')
  assert.equal(firstPart.status, 200)
  const renewedResponse = await s.ctx.client.request(
    `${assetsPath(s.group, s.project.id)}/uploads/${ticket.uploadId}/grant`,
    { method: 'POST', cookie: s.group.account.cookie },
  )
  const renewed = uploadTicketOf(renewedResponse, 200)
  assert.equal(renewed.uploadId, ticket.uploadId)
  assert.deepEqual(
    renewed.uploadedParts.map((part) => part.partNumber),
    [1],
  )
  assert.notEqual(renewed.uploadGrant.url, firstUrl)
  assertNoAssetLeak(renewedResponse, forbiddenTexts(s.group))
  const revokedPut = await putPart(firstUrl, 2, parts1[1]!, 'image/png')
  assert.equal(revokedPut.status, 403)
  for (let index = 1; index < parts1.length; index += 1) {
    const uploaded = await putPart(renewed.uploadGrant.url, index + 1, parts1[index]!, 'image/png')
    assert.equal(uploaded.status, 200)
  }
  const resumed = await s.ctx.client.request(
    `${assetsPath(s.group, s.project.id)}/uploads/${ticket.uploadId}`,
    { cookie: s.group.account.cookie },
  )
  assert.equal(resumed.status, 200)
  assert.deepEqual(
    (resumed.body as { upload: { uploadedParts: { partNumber: number }[] } }).upload.uploadedParts.map(
      (part) => part.partNumber,
    ),
    [1, 2, 3],
  )
  return { ticket, bytes1, sha1: sha256Hex(bytes1) }
}

export async function assertPreRegistrationRejects(
  s: AssetScenario,
  ticket: Awaited<ReturnType<typeof startAssetUpload>>['ticket'],
  sha1: string,
): Promise<void> {
  const wrongDigest = await completeAssetUpload(
    s.ctx,
    s.group,
    s.project,
    ticket.uploadId,
    { sha256: '0'.repeat(64), name: '同名素材', category: 'image', purpose: 'reference' },
    422,
  )
  assert.equal((wrongDigest.body as { code: string }).code, 'ASSET_DIGEST_MISMATCH')
  assertNoAssetLeak(wrongDigest, forbiddenTexts(s.group))
  const emptyList = await listProjectAssets(s.ctx, s.group, s.project)
  assert.equal(emptyList.status, 200)
  assert.equal((emptyList.body as { assets: unknown[] }).assets.length, 0)
  s.platform.failNext('complete')
  const retryableComplete = await completeAssetUpload(
    s.ctx,
    s.group,
    s.project,
    ticket.uploadId,
    { sha256: sha1, name: '同名素材', category: 'image', purpose: 'reference' },
    503,
  )
  assert.equal((retryableComplete.body as { code: string }).code, 'PLATFORM_UNAVAILABLE')
  assertNoAssetLeak(retryableComplete, forbiddenTexts(s.group))
  const stillEmpty = await listProjectAssets(s.ctx, s.group, s.project)
  assert.equal((stillEmpty.body as { assets: unknown[] }).assets.length, 0)
}

export async function completeIdempotent(
  s: AssetScenario,
  ticket: Awaited<ReturnType<typeof startAssetUpload>>['ticket'],
  bytes1: Buffer,
  sha1: string,
): Promise<{
  asset: AssetView
  version1: AssetVersionView
  reference: AssetReferenceView
  holdsV1: string[]
}> {
  const completed = await completeAssetUpload(s.ctx, s.group, s.project, ticket.uploadId, {
    sha256: sha1,
    name: '同名素材',
    category: 'image',
    purpose: 'reference',
  })
  assertNoAssetLeak(completed, forbiddenTexts(s.group))
  const completedBody = completed.body as {
    asset: AssetView
    version: AssetVersionView
    reference: AssetReferenceView
  }
  const { asset, version: version1, reference } = completedBody
  assert.equal(asset.name, '同名素材')
  assert.equal(asset.category, 'image')
  assert.equal(asset.purpose, 'reference')
  assert.equal(version1.sha256, sha1)
  assert.equal(version1.byteSize, bytes1.length)
  assert.equal(version1.versionNumber, 1)
  assert.equal(reference.state, 'active')
  assert.equal(reference.publishable, true)
  assert.equal(reference.versionId, version1.versionId)
  const holdsV1 = s.platform.activeHolds(version1.versionId)
  assert.equal(holdsV1.length, 2)
  assert.ok(holdsV1.some((holder) => holder.startsWith('ref:')))
  assert.ok(holdsV1.some((holder) => holder.startsWith('asset:')))
  assert.equal(s.platform.version(version1.versionId)?.status, 'ready')
  const duplicate = await completeAssetUpload(
    s.ctx,
    s.group,
    s.project,
    ticket.uploadId,
    { sha256: sha1, name: '同名素材', category: 'image', purpose: 'reference' },
    200,
  )
  assertNoAssetLeak(duplicate, forbiddenTexts(s.group))
  const duplicateBody = duplicate.body as { asset: { id: string }; version: { versionId: string } }
  assert.equal(duplicateBody.asset.id, asset.id)
  assert.equal(duplicateBody.version.versionId, version1.versionId)
  assert.deepEqual(s.platform.activeHolds(version1.versionId), holdsV1)
  assert.equal(
    s.platform.holdEvents.filter(
      (event) => event.versionId === version1.versionId && event.outcome === 'active',
    ).length,
    2,
  )
  return { asset, version1, reference, holdsV1 }
}

export async function readVersionRange(
  s: AssetScenario,
  asset: AssetView,
  version1: AssetVersionView,
  bytes1: Buffer,
): Promise<void> {
  const detailBefore = await getAssetDetail(s.ctx, s.group, s.project, asset.id)
  assert.equal(detailBefore.status, 200)
  assertNoAssetLeak(detailBefore, forbiddenTexts(s.group))
  const detailBeforeBody = detailBefore.body as {
    asset: { versions: { versionId: string }[]; reference: { versionId: string } }
  }
  assert.deepEqual(
    detailBeforeBody.asset.versions.map((v) => v.versionId),
    [version1.versionId],
  )
  assert.equal(detailBeforeBody.asset.reference.versionId, version1.versionId)
  const readResponse = await requestReadGrant(s.ctx, s.group, s.project, asset.id, version1.versionId)
  assertNoAssetLeak(readResponse, forbiddenTexts(s.group))
  const full = await readGrantBytes(readResponse)
  assert.equal(full.status, 200)
  assert.deepEqual(full.bytes, bytes1)
  const range = await readGrantBytes(readResponse, 'bytes=2-5')
  assert.equal(range.status, 206)
  assert.equal(range.headers.get('content-range'), `bytes 2-5/${bytes1.length}`)
  assert.deepEqual(range.bytes, bytes1.subarray(2, 6))
}

export async function uploadSecondVersion(
  s: AssetScenario,
  asset: AssetView,
  version1: AssetVersionView,
  bytes1: Buffer,
): Promise<{ bytes2: Buffer; version2: AssetVersionView; refHoldV1: string }> {
  const bytes2 = syntheticPng(2)
  const second = await uploadNewAsset(s.ctx, s.group, s.project, {
    fileName: '同名素材.png',
    bytes: bytes2,
    name: '同名素材',
    category: 'image',
    purpose: 'reference',
    assetId: asset.id,
  })
  assertNoAssetLeak(second.response, forbiddenTexts(s.group))
  const version2 = second.version
  assert.notEqual(version2.versionId, version1.versionId)
  assert.equal(version2.versionNumber, 2)
  const detailAfter = await getAssetDetail(s.ctx, s.group, s.project, asset.id)
  const detailAfterBody = detailAfter.body as {
    asset: {
      currentVersion: { versionId: string }
      versions: { versionId: string }[]
      reference: { versionId: string }
    }
  }
  assert.equal(detailAfterBody.asset.currentVersion.versionId, version2.versionId)
  assert.deepEqual(
    detailAfterBody.asset.versions.map((v) => v.versionId),
    [version1.versionId, version2.versionId],
  )
  assert.equal(detailAfterBody.asset.reference.versionId, version1.versionId)
  const refHoldV1 = s.platform.activeHolds(version1.versionId).find((holder) => holder.startsWith('ref:'))
  assert.ok(refHoldV1)
  assert.ok(!s.platform.activeHolds(version1.versionId).some((holder) => holder.startsWith('asset:')))
  assert.ok(s.platform.activeHolds(version2.versionId).some((holder) => holder.startsWith('asset:')))
  const oldRead = await requestReadGrant(s.ctx, s.group, s.project, asset.id, version1.versionId)
  assert.deepEqual((await readGrantBytes(oldRead)).bytes, bytes1)
  const newRead = await requestReadGrant(s.ctx, s.group, s.project, asset.id, version2.versionId)
  assert.deepEqual((await readGrantBytes(newRead)).bytes, bytes2)
  return { bytes2, version2, refHoldV1 }
}

export async function replaceBySha(
  s: AssetScenario,
  asset: AssetView,
  state: { bytes2: Buffer; version2: AssetVersionView; refHoldV1: string },
  version1: AssetVersionView,
): Promise<void> {
  const replaced = await s.ctx.client.request(`${assetsPath(s.group, s.project.id)}/${asset.id}/replace`, {
    method: 'POST',
    cookie: s.group.account.cookie,
    body: { candidateSha256: sha256Hex(state.bytes2) },
  })
  assert.equal(replaced.status, 200)
  assertNoAssetLeak(replaced, forbiddenTexts(s.group))
  const replacedRef = referenceOf(replaced)
  assert.equal(replacedRef.versionId, state.version2.versionId)
  assert.equal(replacedRef.state, 'active')
  assert.equal(replacedRef.publishable, true)
  assert.ok(!s.platform.activeHolds(version1.versionId).includes(state.refHoldV1))
  assert.ok(s.platform.isHeld(state.version2.versionId, state.refHoldV1))
  const detailReplaced = await getAssetDetail(s.ctx, s.group, s.project, asset.id)
  assert.equal(
    (detailReplaced.body as { asset: { reference: { versionId: string } } }).asset.reference.versionId,
    state.version2.versionId,
  )
  const oldGrantAfterReplace = await requestReadGrant(s.ctx, s.group, s.project, asset.id, version1.versionId)
  assert.equal(oldGrantAfterReplace.status, 201)
  const newGrantAfterReplace = await requestReadGrant(
    s.ctx,
    s.group,
    s.project,
    asset.id,
    state.version2.versionId,
  )
  assert.deepEqual((await readGrantBytes(newGrantAfterReplace)).bytes, state.bytes2)
}

export async function duplicateContentReuse(
  s: AssetScenario,
  asset: AssetView,
  state: { bytes2: Buffer; version2: AssetVersionView },
): Promise<void> {
  const duplicateContent = await uploadNewAsset(s.ctx, s.group, s.project, {
    fileName: '复用内容副本.png',
    bytes: state.bytes2,
    name: '复用内容副本',
    category: 'image',
    purpose: 'cover',
  })
  assert.notEqual(duplicateContent.asset.id, asset.id)
  assert.notEqual(duplicateContent.version.versionId, state.version2.versionId)
  assert.equal(duplicateContent.version.sha256, sha256Hex(state.bytes2))
  assert.equal(s.platform.version(duplicateContent.version.versionId)?.deduplicated, true)
  assert.ok(s.platform.activeHolds(duplicateContent.version.versionId).length >= 2)
  const duplicateRead = await requestReadGrant(
    s.ctx,
    s.group,
    s.project,
    duplicateContent.asset.id,
    duplicateContent.version.versionId,
  )
  assert.deepEqual((await readGrantBytes(duplicateRead)).bytes, state.bytes2)
}
