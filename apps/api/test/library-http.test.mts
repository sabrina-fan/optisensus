import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { startLibraryApiHarness, type LibraryApiHarness } from './support/library-http-setup.mts'
import { createLibraryFixture } from './support/library-http-fixtures.mts'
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
