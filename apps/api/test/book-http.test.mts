import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import { startBookApiHarness, type BookApiHarness } from './support/book-http-setup.mts'
import { cyGroup, verifyBookImportAndImages, verifyStaleConflict } from './support/book-http-lifecycle.mts'
import {
  verifyBookRestored,
  verifyImageRejections,
  verifySeparateCoverChange,
  verifySettingsAndConflicts,
} from './support/book-http-versions.mts'
import {
  verifyImportFailuresAndCompensation,
  verifySourceVersionUnavailable,
} from './support/book-http-failures.mts'
import {
  verifyCrossWorkspaceDenial,
  verifyTamperedInputs,
  verifyUnauthenticated,
  verifyViewerReadOnly,
  verifyWorkbenchAndEntitlementDenial,
} from './support/book-http-isolation.mts'
import { importBook, listCatalog } from './support/book-http-client.mts'
import { sixPagePdf } from './support/book-pdf-fixture.mts'

let harness: BookApiHarness
let ctx: FlowContext

before(async () => {
  harness = await startBookApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})

test('CY-010 书架、六页导入、按需封面书页、重复导入、改封面、版本与重启恢复', async () => {
  const group = await cyGroup(ctx, 'life')
  const state = await verifyBookImportAndImages(ctx, harness.platform, group)
  const changed = await verifySeparateCoverChange(ctx, harness.platform, state)
  const book1Updated = await verifySettingsAndConflicts(ctx, harness.platform, state, changed.book2Updated)
  await verifyImageRejections(ctx, harness.platform, state, changed.book2Updated, state.page5)
  ctx = await harness.restart()
  await verifyBookRestored(ctx, harness.platform, {
    group,
    book1: book1Updated,
    book2: changed.book2Updated,
    book1Cover: state.book1Cover,
    book2Cover: changed.cover5,
    page5: state.page5,
  })
  const catalog = await listCatalog(ctx, group)
  assert.equal(catalog.books.length, 2)
  const restoredFirst = catalog.books.find((entry) => entry.id === state.book1.id)
  const restoredSecond = catalog.books.find((entry) => entry.id === state.book2.id)
  assert.equal(restoredFirst?.title, '新书名')
  assert.equal(restoredFirst?.version, 2)
  assert.equal(restoredFirst?.coverPage, 1)
  assert.equal(restoredSecond?.version, 3)
  assert.equal(restoredSecond?.coverPage, 5)
  await verifyStaleConflict(ctx, group, state.book1.id, 1)
})

test('CY-010 损坏、加密、坏页、超页与平台失败不留下半本书且旧书可读', async () => {
  const group = await cyGroup(ctx, 'fail')
  await verifyImportFailuresAndCompensation(ctx, harness.platform, group)
  const sourceGroup = await cyGroup(ctx, 'source')
  await verifySourceVersionUnavailable(ctx, harness.platform, sourceGroup)
})

test('CY-010 权限隔离、工作台限制、命名空间轮换、viewer 只读与篡改输入', async () => {
  const group = await cyGroup(ctx, 'access')
  const book = await importBook(ctx, group, sixPagePdf(), 'access.pdf')
  await verifyUnauthenticated(ctx, group, book)
  await verifyCrossWorkspaceDenial(ctx)
  await verifyWorkbenchAndEntitlementDenial(ctx, harness.platform)
  await verifyViewerReadOnly(ctx, harness.platform, group)
  await verifyTamperedInputs(ctx, group)
})
