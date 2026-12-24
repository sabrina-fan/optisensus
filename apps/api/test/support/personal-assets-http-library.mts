import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { FlowContext } from './identity-http-fixtures.mts'
import {
  exportZip,
  fetchReadGrant,
  importZip,
  listPersonal,
  requestPersonal,
  sha256Hex,
  sharedVideoPackage,
  signInAgain,
  type IcWorkspace,
  type PackageFixture,
  type PersonalAssetEntryView,
  type PersonalAssetReceipt,
} from './personal-assets-http-setup.mts'

function assertImportCounts(body: {
  imported: { count: number; entryIds: string[]; fileCount: number }
  entries: PersonalAssetEntryView[]
}): void {
  assert.equal(body.imported.count, 4)
  assert.equal(body.imported.entryIds.length, 4)
  assert.equal(body.imported.fileCount, 2)
  assert.equal(body.entries.length, 4)
  assert.equal(new Set(body.entries.map((entry) => entry.id)).size, 4)
  assert.deepEqual(body.entries.map((entry) => entry.id).sort(), [...body.imported.entryIds].sort())
  for (const entry of body.entries) {
    assert.match(entry.id, /^cae_/u)
    assert.equal(entry.references.length, 0)
  }
}

function assertImportedText(entries: readonly PersonalAssetEntryView[]): void {
  const text = entries.find((entry) => entry.kind === 'text')
  assert.equal(text?.content, '雾气中的湖边栈道，清晨柔光')
  assert.equal(text?.assetVersionId, null)
}

function assertImportedImage(entries: readonly PersonalAssetEntryView[], fixture: PackageFixture): void {
  const image = entries.find((entry) => entry.kind === 'image')
  assert.equal(image?.file?.sha256, fixture.pngSha)
  assert.equal(image?.file?.width, 200)
  assert.equal(image?.file?.height, 120)
}

function assertImportedVideos(entries: readonly PersonalAssetEntryView[], fixture: PackageFixture): void {
  const videos = entries.filter((entry) => entry.kind === 'video')
  assert.equal(videos.length, 2)
  assert.equal(videos[0]!.assetVersionId, videos[1]!.assetVersionId)
  assert.equal(videos[0]!.file?.sha256, fixture.videoSha)
  assert.equal(videos[0]!.file?.width, 320)
  assert.equal(videos[0]!.file?.durationMs, 2000)
}

function assertImportMedia(body: { entries: PersonalAssetEntryView[] }, fixture: PackageFixture): void {
  assertImportedText(body.entries)
  assertImportedImage(body.entries, fixture)
  assertImportedVideos(body.entries, fixture)
}

function assertImportResponse(
  response: Awaited<ReturnType<typeof importZip>>,
  fixture: PackageFixture,
): { entries: PersonalAssetEntryView[]; receipt: PersonalAssetReceipt } {
  assert.equal(response.status, 201, response.text)
  const body = response.body as {
    imported: { count: number; entryIds: string[]; fileCount: number }
    entries: PersonalAssetEntryView[]
    receipt: PersonalAssetReceipt
  }
  assertImportCounts(body)
  assertImportMedia(body, fixture)
  return { entries: body.entries, receipt: body.receipt }
}

async function readBytes(
  ctx: FlowContext,
  cookie: string,
  workspaceId: string,
  entryId: string,
): Promise<Buffer> {
  const result = await fetchReadGrant(ctx, cookie, workspaceId, entryId, 'transfer')
  assert.equal(result.status, 200)
  return result.bytes
}

function assertExport(
  response: Awaited<ReturnType<typeof exportZip>>,
  fixture: PackageFixture,
  expectedEntries: number,
  expectedReceiptEntries = expectedEntries,
  requireImage = true,
): { videoSha: string; files: Array<{ sha256: string; storageKey: string }> } {
  assert.equal(response.status, 200, response.text)
  const body = response.body as {
    package: {
      sha256: string
      contentBase64: string
      assets: unknown[]
      files: Array<{ sha256: string; storageKey: string; mimeType: string }>
    }
    receipt: PersonalAssetReceipt
  }
  const archive = Buffer.from(body.package.contentBase64, 'base64')
  assert.equal(sha256Hex(archive), body.package.sha256)
  assert.equal(body.package.assets.length, expectedEntries)
  assert.equal(body.receipt.entryCount, expectedReceiptEntries)
  const video = body.package.files.find((file) => file.mimeType === 'video/webm')
  assert.ok(video)
  assert.equal(video.sha256, fixture.videoSha)
  const image = body.package.files.find((file) => file.mimeType === 'image/png')
  if (requireImage) assert.ok(image)
  if (image) assert.equal(image.sha256, fixture.pngSha)
  return { videoSha: video.sha256, files: body.package.files }
}

async function verifyAcrossSessions(
  ctx: FlowContext,
  workspace: IcWorkspace,
  expected: { entries: PersonalAssetEntryView[]; receipt: PersonalAssetReceipt },
  fixture: PackageFixture,
): Promise<PersonalAssetEntryView[]> {
  for (let round = 0; round < 3; round += 1) {
    const cookie = round === 0 ? workspace.account.cookie : await signInAgain(ctx, workspace.account.email)
    const listed = await listPersonal(ctx, cookie, workspace.workspaceId)
    assert.deepEqual(listed.receipt, expected.receipt)
    assert.deepEqual(
      listed.entries.map((entry) => entry.id),
      expected.entries.map((entry) => entry.id),
    )
    const video = listed.entries.find((entry) => entry.kind === 'video')!
    const bytes = await readBytes(ctx, cookie, workspace.workspaceId, video.id)
    assert.equal(sha256Hex(bytes), fixture.videoSha)
    const image = listed.entries.find((entry) => entry.kind === 'image')!
    assert.equal(sha256Hex(await readBytes(ctx, cookie, workspace.workspaceId, image.id)), fixture.pngSha)
  }
  const again = await listPersonal(ctx, workspace.account.cookie, workspace.workspaceId)
  return again.entries
}

async function verifyLibraryFilters(ctx: FlowContext, cookie: string, workspaceId: string): Promise<void> {
  const filtered = await listPersonal(ctx, cookie, workspaceId, '?kind=video&category=视频')
  assert.equal(filtered.count, 4)
  assert.equal(filtered.total, 8)
  assert.ok(filtered.entries.every((entry) => entry.kind === 'video'))
  const searched = await listPersonal(ctx, cookie, workspaceId, '?tag=湖边&q=湖畔提示词')
  assert.equal(searched.count, 2)
  assert.ok(searched.entries.every((entry) => entry.kind === 'text'))
}

async function verifyDeleteAndExport(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
  fixture: PackageFixture,
  firstVideos: readonly PersonalAssetEntryView[],
): Promise<void> {
  const { workspaceId } = workspace
  const cookie = workspace.account.cookie
  const versionA = firstVideos[0]!.assetVersionId!
  const exportBefore = assertExport(await exportZip(ctx, cookie, workspaceId), fixture, 8)
  const deletedId = firstVideos[0]!.id
  const sibling = firstVideos[1]!
  const deletion = await requestPersonal(ctx, cookie, workspaceId, `/entries/${deletedId}/delete`, {
    body: {},
  })
  assert.equal(deletion.status, 200, deletion.text)
  const deletedBody = deletion.body as {
    deleted: { entryId: string; removed: boolean }
    outbox: { drained: number; pending: number }
    receipt: PersonalAssetReceipt
  }
  assert.deepEqual(deletedBody.deleted, { entryId: deletedId, removed: true })
  assert.equal(deletedBody.outbox.pending, 0)
  assert.equal(deletedBody.receipt.entryCount, 7)
  assert.equal(platform.isHeld(versionA, `personal-entry:${deletedId}`), false)
  assert.equal(platform.isHeld(versionA, `personal-entry:${sibling.id}`), true)
  assert.deepEqual(platform.activeHolds(versionA), [`personal-entry:${sibling.id}`])
  assert.equal(platform.version(versionA)?.status, 'ready')

  const afterDelete = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(afterDelete.entries.length, 7)
  assert.ok(!afterDelete.entries.some((entry) => entry.id === deletedId))
  assert.deepEqual(afterDelete.receipt, deletedBody.receipt)
  assert.equal(sha256Hex(await readBytes(ctx, cookie, workspaceId, sibling.id)), fixture.videoSha)
  const goneGrant = await fetchReadGrant(ctx, cookie, workspaceId, deletedId, 'preview')
  assert.equal(goneGrant.status, 404)
  const exportAfter = assertExport(await exportZip(ctx, cookie, workspaceId), fixture, 7)
  assert.equal(exportAfter.videoSha, exportBefore.videoSha)
  assert.ok(exportAfter.files.length >= 2)
  const selected = assertExport(
    await exportZip(ctx, cookie, workspaceId, { entryIds: [sibling.id] }),
    fixture,
    1,
    7,
    false,
  )
  assert.equal(selected.files.length, 1)
  await verifyAcrossSessions(
    ctx,
    workspace,
    { entries: afterDelete.entries, receipt: afterDelete.receipt },
    fixture,
  )
}

export async function runLibraryScenario(
  ctx: FlowContext,
  platform: AssetsPlatformStub,
  workspace: IcWorkspace,
): Promise<void> {
  const { workspaceId } = workspace
  const cookie = workspace.account.cookie
  const fixture = sharedVideoPackage()
  const initial = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(initial.entries.length, 0)
  assert.equal(initial.receipt.revision, 0)
  assert.equal(initial.receipt.receiptId, null)

  const first = assertImportResponse(await importZip(ctx, cookie, workspaceId, fixture.archive), fixture)
  const second = assertImportResponse(await importZip(ctx, cookie, workspaceId, fixture.archive), fixture)
  const allAfterImport = await listPersonal(ctx, cookie, workspaceId)
  assert.equal(allAfterImport.entries.length, 8)
  assert.equal(new Set(allAfterImport.entries.map((entry) => entry.id)).size, 8)
  assert.ok(!first.entries.some((left) => second.entries.some((right) => right.id === left.id)))
  assert.deepEqual(allAfterImport.receipt, second.receipt)
  assert.notEqual(first.receipt.digest, second.receipt.digest)

  const firstVideos = first.entries.filter((entry) => entry.kind === 'video')
  const secondVideos = second.entries.filter((entry) => entry.kind === 'video')
  assert.notEqual(firstVideos[0]!.assetVersionId, secondVideos[0]!.assetVersionId)
  const versionA = firstVideos[0]!.assetVersionId!
  assert.deepEqual(
    platform.activeHolds(versionA).sort(),
    firstVideos.map((entry) => `personal-entry:${entry.id}`).sort(),
  )
  await verifyAcrossSessions(
    ctx,
    workspace,
    { entries: allAfterImport.entries, receipt: second.receipt },
    fixture,
  )
  await verifyLibraryFilters(ctx, cookie, workspaceId)
  await verifyDeleteAndExport(ctx, platform, workspace, fixture, firstVideos)
}
