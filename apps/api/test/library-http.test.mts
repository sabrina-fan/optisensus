import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { startLibraryApiHarness, type LibraryApiHarness } from './support/library-http-setup.mts'
import { makeMp4 } from './support/library-media-fixtures.mts'
import {
  actorOf,
  commitLibraryOk,
  createLibraryFixture,
  listLibrary,
  prepareLibraryOk,
  sha256Of,
  uploadLibrary,
  uploadNewVideo,
} from './support/library-http-fixtures.mts'
import {
  verifyDirectoryReselection,
  verifyNoUnselectedUploads,
  verifyUploadFailuresAndValidation,
} from './support/library-http-scenarios-upload.mts'
import { verifierCancelGuard, verifySelectionScenarios } from './support/library-http-scenarios-selection.mts'
import {
  verifyConcurrentPrepare,
  verifyCrashRecovery,
} from './support/library-http-scenarios-concurrency.mts'
import { verifyLibraryAccess } from './support/library-http-scenarios-access.mts'

let harness: LibraryApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startLibraryApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

test('CY-002 目录比对、按需上传、重选变更、失败补偿与拒绝未选上传', async () => {
  const fixture = await createLibraryFixture(ctx, 'upload')
  await verifyDirectoryReselection(ctx, fixture, harness.platform)
  await verifyUploadFailuresAndValidation(ctx, fixture, harness.platform)
  const second = await createLibraryFixture(ctx, 'upload-only')
  await verifyNoUnselectedUploads(ctx, second, harness.platform)
})

test('CY-002 连续替换后，原镜头编号仍指向最新素材', async () => {
  const actor = actorOf(await createLibraryFixture(ctx, 'replace'))
  const original = await uploadNewVideo(ctx, actor, {
    relativePath: '翻书/A.mp4',
    category: 'flip',
    bytes: makeMp4({ tag: 'original' }),
  })
  const reused = await uploadLibrary(ctx, actor, {
    relativePath: '翻书/a.MP4',
    category: 'flip',
    bytes: makeMp4({ tag: 'original' }),
  })
  assert.equal(reused.status, 200)
  assert.equal((await listLibrary(ctx, actor)).length, 1)
  const job = await prepareLibraryOk(ctx, actor, {
    bookId: '1111111111111111',
    fps: 30,
    scenes: [{ kind: 'book', text: '翻页', from: 0, to: 30 }],
  })
  const itemId = job.shots[0]!.itemId
  assert.equal(itemId, original.id)
  for (const [index, relativePath] of ['翻书/A.mp4', '翻书/a.MP4', '翻书/A.mp4'].entries()) {
    const durationMs = 4100 + index * 100
    const bytes = makeMp4({ tag: 'version-' + index, durationMs })
    const result = await uploadLibrary(ctx, actor, { relativePath, category: 'flip', bytes })
    assert.equal(result.status, 201)
    const items = await listLibrary(ctx, actor)
    assert.equal(items.length, 1)
    const current = items.find((item) => item.id === itemId)
    assert.ok(current, '原镜头编号已失效')
    assert.equal(current.createdAt, original.createdAt)
    assert.equal(current.relativePath, relativePath)
    assert.equal(current.sha256, sha256Of(bytes))
    assert.equal(current.durationMs, durationMs)
    if (index === 0) assert.equal((await commitLibraryOk(ctx, actor, job.id)).shots[0]!.itemId, itemId)
  }
})

test('CY-002 翻书优先、内页回退、单一复用、多选避让、取消释放与去重', async () => {
  const fixture = await createLibraryFixture(ctx, 'selection')
  await verifySelectionScenarios(ctx, fixture)
  const guard = await createLibraryFixture(ctx, 'cancel-guard')
  await verifierCancelGuard(ctx, guard)
})

test('CY-002 权限隔离、篡改输入与真实并发选镜争用', async () => {
  const access = await createLibraryFixture(ctx, 'access')
  await verifyLibraryAccess(ctx, access)
  const concurrency = await createLibraryFixture(ctx, 'concurrency')
  await verifyConcurrentPrepare(ctx, concurrency)
})

test('CY-002 进程崩溃后租约过期恢复占用与历史记录保留', async () => {
  const crash = await createLibraryFixture(ctx, 'crash')
  ctx = await verifyCrashRecovery(ctx, harness, crash)
})
