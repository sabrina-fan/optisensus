import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { buildPdfFixture, corruptPdf, encryptedPdf, sixPagePdf } from './book-pdf-fixture.mts'
import {
  getBookImage,
  importBook,
  importBookRaw,
  listCatalog,
  openBookOk,
  type BookDetail,
} from './book-http-client.mts'
import {
  assertBookFailure,
  assertHeldSource,
  assertJpegImage,
  type FailureExpectation,
} from './book-http-assertions.mts'

type Baseline = {
  book: BookDetail
  cover: Buffer
  page: Buffer
}

type BadCase = {
  label: string
  bytes: Buffer
  fileName: string
  expectation: FailureExpectation
  contentType?: string
}

async function captureBaseline(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
): Promise<Baseline> {
  const book = await importBook(ctx, group, sixPagePdf(), 'six.pdf')
  assertHeldSource(platform, book.source)
  const cover = await getBookImage(ctx, group, book.id, { kind: 'cover' })
  const page = await getBookImage(ctx, group, book.id, { kind: 'page', page: 5 })
  return { book, cover: cover.bytes, page: page.bytes }
}

async function assertCatalogIds(
  ctx: PermissionContext,
  group: SyntheticGroup,
  expectedIds: readonly string[],
): Promise<void> {
  const catalog = await listCatalog(ctx, group)
  assert.deepEqual(catalog.books.map((entry) => entry.id).sort(), [...expectedIds].sort())
  for (const entry of catalog.books) assert.notEqual(entry.title, '')
}

async function assertBaselineReadable(
  ctx: PermissionContext,
  group: SyntheticGroup,
  baseline: Baseline,
): Promise<void> {
  const opened = await openBookOk(ctx, group, baseline.book.id)
  assert.equal(opened.version, baseline.book.version)
  assert.equal(opened.source.versionId, baseline.book.source.versionId)
  const cover = await getBookImage(ctx, group, baseline.book.id, { kind: 'cover' })
  assert.equal(cover.status, 200)
  assert.deepEqual(cover.bytes, baseline.cover)
  const page = await getBookImage(ctx, group, baseline.book.id, { kind: 'page', page: 5 })
  assert.equal(page.status, 200)
  assert.deepEqual(page.bytes, baseline.page)
  await assertJpegImage(page, {
    width: 1500,
    height: 1125,
    page: 5,
    rotation: 90,
    orientation: 'landscape',
    version: 1,
    coverPage: 1,
    variant: 'page',
  })
}

function inputBadCases(): BadCase[] {
  return [
    {
      label: 'corrupt',
      bytes: corruptPdf(),
      fileName: 'broken.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PDF_CORRUPT',
        messageIncludes: ['broken.pdf', '损坏', '无法解析'],
      },
    },
    {
      label: 'encrypted',
      bytes: encryptedPdf(),
      fileName: 'locked.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PDF_ENCRYPTED',
        messageIncludes: ['请先提供可直接打开的PDF。'],
      },
    },
    {
      label: 'non-pdf-extension',
      bytes: sixPagePdf(),
      fileName: 'notes.txt',
      expectation: {
        status: 400,
        code: 'BOOK_PDF_FILE_INVALID',
        messageIncludes: ['请导入150MB以内的PDF。'],
      },
    },
  ]
}

function extremePageCases(): BadCase[] {
  return [
    {
      label: 'tiny-page-width',
      bytes: buildPdfFixture({ badPage: { page: 2, box: '[0 0 0.01 800]' } }),
      fileName: 'tiny.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PAGE_BAD',
        messageIncludes: ['第 2 页'],
      },
    },
    {
      label: 'huge-page-box',
      bytes: buildPdfFixture({ badPage: { page: 3, box: '[0 0 30000 800]' } }),
      fileName: 'huge.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PAGE_BAD',
        messageIncludes: ['第 3 页'],
      },
    },
    {
      label: 'unsafe-canvas-size',
      bytes: buildPdfFixture({ badPage: { page: 4, box: '[0 0 1 8000]' } }),
      fileName: 'tall.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PAGE_BAD',
        messageIncludes: ['第 4 页'],
      },
    },
  ]
}

function structureBadCases(): BadCase[] {
  return [
    {
      label: 'random-bytes',
      bytes: Buffer.from('this is not a pdf document', 'utf8'),
      fileName: 'random.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PDF_CORRUPT',
        messageIncludes: ['random.pdf'],
      },
    },
    {
      label: 'empty-file',
      bytes: Buffer.alloc(0),
      fileName: 'empty.pdf',
      expectation: {
        status: 400,
        code: 'BOOK_PDF_FILE_INVALID',
        messageIncludes: ['请导入150MB以内的PDF。'],
      },
    },
    {
      label: 'bad-rotation',
      bytes: buildPdfFixture({ rotatePage: 4, rotateAngle: 45 }),
      fileName: 'rotate.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PAGE_BAD',
        messageIncludes: ['第 4 页', '旋转角度'],
      },
    },
    {
      label: 'too-many-pages',
      bytes: buildPdfFixture({ pageCount: 1501 }),
      fileName: 'long.pdf',
      expectation: {
        status: 422,
        code: 'BOOK_PDF_PAGE_COUNT_INVALID',
        messageIncludes: ['PDF页数需要在1至1500页之间。'],
      },
    },
    ...extremePageCases(),
  ]
}

function badCases(): BadCase[] {
  return [...inputBadCases(), ...structureBadCases()]
}

async function assertBadCaseWithoutSideEffects(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  baseline: Baseline,
  bad: BadCase,
): Promise<void> {
  const requests = platform.requests.length
  const holds = platform.holdEvents.length
  const response = await importBookRaw(ctx, group, {
    bytes: bad.bytes,
    fileName: bad.fileName,
    ...(bad.contentType === undefined ? {} : { contentType: bad.contentType }),
  })
  assertBookFailure(response, {
    ...bad.expectation,
    forbiddenTexts: [group.workspaceId, group.namespace],
  })
  assert.equal(platform.requests.length, requests, `${bad.label} 不应访问平台`)
  assert.equal(platform.holdEvents.length, holds, `${bad.label} 不应变更平台持有`)
  await assertCatalogIds(ctx, group, [baseline.book.id])
  await assertBaselineReadable(ctx, group, baseline)
}

async function verifyPlatformFault(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  input: { baseline: Baseline; kind: 'complete' | 'hold'; expectedIds: readonly string[] },
): Promise<string> {
  const { baseline, kind, expectedIds } = input
  const holdStart = platform.holdEvents.length
  platform.failNext(kind)
  const failed = await importBookRaw(ctx, group, {
    bytes: sixPagePdf(),
    fileName: `${kind}-fail.pdf`,
  })
  assertBookFailure(failed, {
    status: 503,
    code: 'PLATFORM_UNAVAILABLE',
    forbiddenTexts: [group.workspaceId, group.namespace],
  })
  await assertCatalogIds(ctx, group, expectedIds)
  await assertBaselineReadable(ctx, group, baseline)
  const newHolds = platform.holdEvents.slice(holdStart)
  if (kind === 'hold') {
    const faultEvent = newHolds.find((event) => event.outcome === 'fault')
    assert.ok(faultEvent, '应记录一次持有失败')
    assert.deepEqual(platform.activeHolds(faultEvent.versionId), [])
    return faultEvent.versionId
  }
  assert.deepEqual(newHolds, [])
  return ''
}

async function verifyRecoveryAfterFault(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  input: { baseline: Baseline; expectedIds: readonly string[]; failedVersionId: string },
): Promise<BookDetail> {
  const { baseline, expectedIds, failedVersionId } = input
  const recovered = await importBook(ctx, group, sixPagePdf(), 'recovered.pdf')
  assertHeldSource(platform, recovered.source)
  assert.notEqual(recovered.id, baseline.book.id)
  await assertCatalogIds(ctx, group, [...expectedIds, recovered.id])
  assert.ok(
    !(await listCatalog(ctx, group)).books.some((entry) => entry.source?.versionId === failedVersionId),
    '失败导入版本不应被书籍引用',
  )
  const cover = await getBookImage(ctx, group, recovered.id, { kind: 'cover' })
  assert.equal(cover.status, 200)
  await assertBaselineReadable(ctx, group, baseline)
  return recovered
}

export async function verifyImportFailuresAndCompensation(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
): Promise<void> {
  const baseline = await captureBaseline(ctx, platform, group)
  for (const bad of badCases()) {
    await assertBadCaseWithoutSideEffects(ctx, platform, group, baseline, bad)
  }
  const completeFailure = await verifyPlatformFault(ctx, platform, group, {
    baseline,
    kind: 'complete',
    expectedIds: [baseline.book.id],
  })
  const recovered1 = await verifyRecoveryAfterFault(ctx, platform, group, {
    baseline,
    expectedIds: [baseline.book.id],
    failedVersionId: completeFailure,
  })
  const currentIds = [baseline.book.id, recovered1.id]
  const holdFailure = await verifyPlatformFault(ctx, platform, group, {
    baseline,
    kind: 'hold',
    expectedIds: currentIds,
  })
  await verifyRecoveryAfterFault(ctx, platform, group, {
    baseline,
    expectedIds: currentIds,
    failedVersionId: holdFailure,
  })
}

export async function verifySourceVersionUnavailable(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
): Promise<void> {
  const book = await importBook(ctx, group, sixPagePdf(), 'source-check.pdf')
  const cover = await getBookImage(ctx, group, book.id, { kind: 'cover' })
  const page5 = await getBookImage(ctx, group, book.id, { kind: 'page', page: 5 })
  assert.equal(cover.status, 200)
  assert.equal(page5.status, 200)
  assert.equal(platform.markPendingDelete(book.source.versionId), true)
  const cachedCover = await getBookImage(ctx, group, book.id, { kind: 'cover' })
  assert.deepEqual(cachedCover.bytes, cover.bytes)
  const cachedPage5 = await getBookImage(ctx, group, book.id, { kind: 'page', page: 5 })
  assert.deepEqual(cachedPage5.bytes, page5.bytes)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const rejected = await getBookImage(ctx, group, book.id, { kind: 'page', page: 3 })
    assertBookFailure(rejected, {
      status: 409,
      code: 'BOOK_SOURCE_VERSION_MISMATCH',
      messageIncludes: ['版本不可用', '不一致'],
      forbiddenTexts: [group.workspaceId, group.namespace],
    })
  }
  const opened = await openBookOk(ctx, group, book.id)
  assert.equal(opened.source.versionId, book.source.versionId)
  await assertCatalogIds(ctx, group, [book.id])
}
