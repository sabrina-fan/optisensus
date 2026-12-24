import assert from 'node:assert/strict'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { libraryRequest, type LibraryItemView } from './library-http-client.mts'
import {
  assertFailure,
  compareLibrary,
  comparisonFile,
  deleteLibrary,
  fileEntry,
  listLibrary,
  sha256Of,
  uploadLibrary,
  uploadNewVideo,
  type LibraryActor,
  type LibraryFixture,
  type UploadItemInput,
} from './library-http-fixtures.mts'
import { corruptVideo, makeMp4 } from './library-media-fixtures.mts'

export function uploadStartsOf(platform: AssetsPlatformStub): number {
  return platform.requests.filter(
    (request) => request.method === 'POST' && request.pathname === '/v1/storage/uploads',
  ).length
}

function acquiredVersions(platform: AssetsPlatformStub, since: number): string[] {
  return [
    ...new Set(
      platform.holdEvents
        .slice(since)
        .filter((event) => event.action === 'acquire')
        .map((event) => event.versionId),
    ),
  ]
}

function uploadBody(response: ApiResponse): { uploaded: boolean; replaced: boolean; item: LibraryItemView } {
  assert.ok(response.status === 200 || response.status === 201, `上传响应异常: ${response.text}`)
  return response.body as { uploaded: boolean; replaced: boolean; item: LibraryItemView }
}

function manifestOf(input: { flipA: Buffer; pageB: Buffer; hidden: Buffer }): Record<string, unknown>[] {
  return [
    fileEntry('翻书/翻页-A.mp4', input.flipA),
    fileEntry('内页/B.mp4', input.pageB),
    fileEntry('翻书/损坏.mp4', corruptVideo()),
    fileEntry('翻书/新增.mp4', makeMp4({ tag: 'D1' })),
    fileEntry('翻书/notes.txt', Buffer.from('notes')),
    { relativePath: '翻书/超大.mp4', size: 300_000_001, sha256: 'a'.repeat(64) },
    { relativePath: '翻书/空.mp4', size: 0, sha256: 'a'.repeat(64) },
    {
      relativePath: '翻书/隐藏标记.mp4',
      size: input.hidden.length,
      sha256: sha256Of(input.hidden),
      hidden: true,
    },
  ]
}

function assertInitialComparison(comparison: Awaited<ReturnType<typeof compareLibrary>>): void {
  assert.deepEqual(comparison.counts, { added: 4, changed: 0, unchanged: 0, removed: 0, ignored: 4 })
  for (const path of ['翻书/翻页-A.mp4', '内页/B.mp4', '翻书/损坏.mp4', '翻书/新增.mp4']) {
    const entry = comparisonFile(comparison, path)
    assert.equal(entry.change, 'added')
    assert.equal(entry.uploadRequired, true)
  }
  const reasons = comparison.ignored.map((entry) => entry.reason).sort()
  assert.deepEqual(reasons, ['empty', 'hidden', 'oversize', 'unsupported'])
}

async function initialManifestCheck(
  ctx: PermissionContext,
  actor: LibraryActor,
  platform: AssetsPlatformStub,
) {
  const flipA = makeMp4({ tag: 'A1' })
  const pageB = makeMp4({ tag: 'B1' })
  const hidden = makeMp4({ tag: 'H1' })
  const startsBefore = uploadStartsOf(platform)
  const manifest = manifestOf({ flipA, pageB, hidden })
  const comparison = await compareLibrary(ctx, actor, manifest)
  assertInitialComparison(comparison)
  assert.equal(uploadStartsOf(platform), startsBefore, '目录比对不得触发上传')
  const tampered = await libraryRequest(ctx, actor.target, '/selection/compare', {
    method: 'POST',
    cookie: actor.cookie,
    body: { files: [], workspaceId: actor.target.workspaceId },
  })
  assertFailure(tampered, { status: 400, code: 'INVALID_LIBRARY_INPUT' })
  return { flipA, pageB, hidden }
}

async function verifySelectiveUpload(
  ctx: PermissionContext,
  actor: LibraryActor,
  platform: AssetsPlatformStub,
  files: { flipA: Buffer; pageB: Buffer },
): Promise<{ pageBVersion: string; corruptVersion: string }> {
  const starts = uploadStartsOf(platform)
  const holds = platform.holdEvents.length
  const flipItem = await uploadNewVideo(ctx, actor, {
    bytes: files.flipA,
    relativePath: '翻书/翻页-A.mp4',
    category: 'flip',
  })
  assert.equal(flipItem.corrupt, false)
  assert.equal(flipItem.durationMs, 3000)
  assert.equal(flipItem.width, 1080)
  assert.equal(flipItem.height, 1920)
  assert.equal(flipItem.purpose, 'footage')
  await uploadNewVideo(ctx, actor, {
    bytes: files.pageB,
    relativePath: '内页/B.mp4',
    category: 'page',
  })
  assert.equal(uploadStartsOf(platform), starts + 2, '只应上传选中的两个素材')
  const versions = acquiredVersions(platform, holds)
  assert.equal(versions.length, 2)
  for (const versionId of versions) assert.equal(platform.activeHolds(versionId).length, 2)
  const pageBVersion = versions[1]!
  const corruptItem = await uploadNewVideo(ctx, actor, {
    bytes: corruptVideo(),
    relativePath: '翻书/损坏.mp4',
    category: 'flip',
  })
  assert.equal(corruptItem.corrupt, true)
  assert.equal(corruptItem.durationMs, null)
  const corruptVersion = acquiredVersions(platform, holds).find((id) => !versions.includes(id))
  assert.ok(corruptVersion)
  const items = await listLibrary(ctx, actor)
  assert.deepEqual(
    items.map((item) => item.relativePath).sort(),
    ['内页/B.mp4', '翻书/损坏.mp4', '翻书/翻页-A.mp4'].sort(),
  )
  assert.equal(items.find((item) => item.relativePath === '翻书/损坏.mp4')?.corrupt, true)
  return { pageBVersion, corruptVersion }
}

async function verifyDuplicateAndReplace(
  ctx: PermissionContext,
  actor: LibraryActor,
  platform: AssetsPlatformStub,
  files: { flipA: Buffer; pageB: Buffer },
  initial: { pageBVersion: string },
): Promise<{ pageItem: LibraryItemView; replacedVersionId: string }> {
  const itemsBefore = await listLibrary(ctx, actor)
  const flipBefore = itemsBefore.find((item) => item.relativePath === '翻书/翻页-A.mp4')!
  const starts = uploadStartsOf(platform)
  const duplicate = uploadBody(
    await uploadLibrary(ctx, actor, {
      bytes: files.flipA,
      relativePath: '翻书/翻页-A.mp4',
      category: 'flip',
      expectedSha256: sha256Of(files.flipA),
    }),
  )
  assert.equal(duplicate.uploaded, false)
  assert.equal(duplicate.item.id, flipBefore.id)
  assert.equal(uploadStartsOf(platform), starts, '相同摘要重复上传不得再次上传')
  const pageB2 = makeMp4({ tag: 'B2', durationMs: 4200 })
  const holds = platform.holdEvents.length
  const replaced = uploadBody(
    await uploadLibrary(ctx, actor, {
      bytes: pageB2,
      relativePath: '内页/B.mp4',
      category: 'page',
      expectedSha256: sha256Of(pageB2),
    }),
  )
  assert.equal(replaced.uploaded, true)
  assert.equal(replaced.replaced, true)
  assert.equal(replaced.item.sha256, sha256Of(pageB2))
  assert.equal(replaced.item.size, pageB2.length)
  assert.equal(uploadStartsOf(platform), starts + 1)
  assert.equal(platform.activeHolds(initial.pageBVersion).length, 0, '被替换素材应释放占用')
  const releases = platform.holdEvents
    .slice(holds)
    .filter((event) => event.action === 'release' && event.versionId === initial.pageBVersion)
  assert.equal(releases.length, 2)
  const items = await listLibrary(ctx, actor)
  assert.equal(items.length, 3)
  return { pageItem: replaced.item, replacedVersionId: acquiredVersions(platform, holds)[0] ?? '' }
}

export async function verifyDirectoryReselection(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  platform: AssetsPlatformStub,
): Promise<void> {
  const actor = { target: fixture.target, cookie: fixture.group.account.cookie }
  assert.deepEqual(await listLibrary(ctx, actor), [])
  const files = await initialManifestCheck(ctx, actor, platform)
  const initial = await verifySelectiveUpload(ctx, actor, platform, files)
  const pageB2 = makeMp4({ tag: 'B2', durationMs: 4200 })
  const manifest = manifestOf({ flipA: files.flipA, pageB: pageB2, hidden: files.hidden }).filter(
    (entry) => entry.relativePath !== '翻书/损坏.mp4',
  )
  const starts = uploadStartsOf(platform)
  const comparison = await compareLibrary(ctx, actor, manifest)
  assert.equal(uploadStartsOf(platform), starts, '重选比对不得触发上传')
  assert.equal(comparison.counts.changed, 1)
  assert.equal(comparison.counts.unchanged, 1)
  assert.equal(comparison.counts.added, 1)
  assert.equal(comparison.counts.removed, 1)
  assert.equal(comparisonFile(comparison, '内页/B.mp4').change, 'changed')
  assert.equal(comparisonFile(comparison, '内页/B.mp4').uploadRequired, true)
  assert.equal(comparisonFile(comparison, '翻书/翻页-A.mp4').change, 'unchanged')
  assert.equal(comparisonFile(comparison, '翻书/损坏.mp4').change, 'removed')
  assert.equal(comparisonFile(comparison, '翻书/损坏.mp4').uploadRequired, false)
  assert.equal(comparisonFile(comparison, '翻书/新增.mp4').change, 'added')
  const replaced = await verifyDuplicateAndReplace(ctx, actor, platform, files, initial)
  assert.equal(replaced.pageItem.relativePath, '内页/B.mp4')
  const added = await uploadNewVideo(ctx, actor, {
    bytes: makeMp4({ tag: 'D1' }),
    relativePath: '翻书/新增.mp4',
    category: 'flip',
  })
  assert.equal(added.corrupt, false)
  const listed = await listLibrary(ctx, actor)
  const deleted = await deleteLibrary(
    ctx,
    actor,
    listed.find((item) => item.relativePath === '翻书/损坏.mp4')!.id,
  )
  assert.equal(deleted.status, 200)
  assert.equal(platform.activeHolds(initial.corruptVersion).length, 0)
  const afterDelete = await listLibrary(ctx, actor)
  assert.equal(afterDelete.length, 3)
  const finalComparison = await compareLibrary(ctx, actor, manifest)
  assert.deepEqual(finalComparison.counts, { added: 0, changed: 0, unchanged: 3, removed: 0, ignored: 4 })
  assert.equal(uploadStartsOf(platform), starts + 2)
}

export async function verifyUploadFailuresAndValidation(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  platform: AssetsPlatformStub,
): Promise<void> {
  const actor = { target: fixture.target, cookie: fixture.group.account.cookie }
  const baseline = makeMp4({ tag: 'Base' })
  await uploadNewVideo(ctx, actor, { bytes: baseline, relativePath: '翻书/基线.mp4', category: 'flip' })
  const listBefore = await listLibrary(ctx, actor)
  platform.failNext('complete')
  const completeFail = await uploadLibrary(ctx, actor, {
    bytes: makeMp4({ tag: 'FailComplete' }),
    relativePath: '翻书/失败完成.mp4',
    category: 'flip',
  })
  assertFailure(completeFail, { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  platform.failNext('hold')
  const holdFail = await uploadLibrary(ctx, actor, {
    bytes: makeMp4({ tag: 'FailHold' }),
    relativePath: '翻书/失败占用.mp4',
    category: 'flip',
  })
  assertFailure(holdFail, { status: 503, code: 'PLATFORM_UNAVAILABLE' })
  assert.deepEqual(await listLibrary(ctx, actor), listBefore, '上传失败不得留下半条素材')
  const starts = uploadStartsOf(platform)
  await verifyUploadRejections(ctx, actor, platform, starts)
}

async function verifyUploadRejections(
  ctx: PermissionContext,
  actor: LibraryActor,
  platform: AssetsPlatformStub,
  starts: number,
): Promise<void> {
  const cases: { input: UploadItemInput; expected: { status: number; code: string } }[] = [
    {
      input: { bytes: makeMp4(), relativePath: '.hidden/secret.mp4', category: 'flip' },
      expected: { status: 400, code: 'LIBRARY_FILE_HIDDEN' },
    },
    {
      input: { bytes: makeMp4(), relativePath: '翻书/隐藏.mp4', category: 'flip', hidden: 'true' },
      expected: { status: 400, code: 'LIBRARY_FILE_HIDDEN' },
    },
    {
      input: { bytes: Buffer.from('txt'), relativePath: '翻书/notes.txt', category: 'flip' },
      expected: { status: 400, code: 'LIBRARY_FILE_UNSUPPORTED' },
    },
    {
      input: {
        bytes: makeMp4({ tag: 'Digest' }),
        relativePath: '翻书/摘要不符.mp4',
        category: 'flip',
        expectedSha256: '0'.repeat(64),
      },
      expected: { status: 422, code: 'LIBRARY_DIGEST_MISMATCH' },
    },
    {
      input: { bytes: Buffer.alloc(0), relativePath: '翻书/空文件.mp4', category: 'flip' },
      expected: { status: 400, code: 'INVALID_LIBRARY_INPUT' },
    },
    {
      input: { bytes: makeMp4(), relativePath: '翻书/分类错误.mp4', category: 'unknown' },
      expected: { status: 400, code: 'INVALID_LIBRARY_INPUT' },
    },
    {
      input: { bytes: makeMp4(), relativePath: '../越界.mp4', category: 'flip' },
      expected: { status: 400, code: 'INVALID_LIBRARY_INPUT' },
    },
    {
      input: { bytes: makeMp4(), relativePath: 'x.mp4', pathHeader: 'bad%ZZ', category: 'flip' },
      expected: { status: 400, code: 'INVALID_LIBRARY_INPUT' },
    },
  ]
  for (const entry of cases) {
    const response = await uploadLibrary(ctx, actor, entry.input)
    assertFailure(response, entry.expected)
  }
  assert.equal(uploadStartsOf(platform), starts, '被拒绝的上传不得访问中台')
  const missing = await deleteLibrary(ctx, actor, 'lit_00000000-0000-4000-8000-000000000000')
  assertFailure(missing, { status: 404, code: 'LIBRARY_ITEM_NOT_FOUND' })
}

export async function verifyNoUnselectedUploads(
  ctx: PermissionContext,
  fixture: LibraryFixture,
  platform: AssetsPlatformStub,
): Promise<void> {
  const actor = { target: fixture.target, cookie: fixture.group.account.cookie }
  const selected = makeMp4({ tag: 'Selected' })
  const notSelected = makeMp4({ tag: 'NotSelected' })
  const manifest = [fileEntry('翻书/选中.mp4', selected), fileEntry('翻书/未选.mp4', notSelected)]
  const comparison = await compareLibrary(ctx, actor, manifest)
  assert.equal(comparison.counts.added, 2)
  const starts = uploadStartsOf(platform)
  await uploadNewVideo(ctx, actor, { bytes: selected, relativePath: '翻书/选中.mp4', category: 'flip' })
  assert.equal(uploadStartsOf(platform), starts + 1)
  const items = await listLibrary(ctx, actor)
  assert.deepEqual(
    items.map((item) => item.relativePath),
    ['翻书/选中.mp4'],
  )
}
