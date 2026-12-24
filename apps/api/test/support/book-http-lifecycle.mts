import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import { sixPagePdf } from './book-pdf-fixture.mts'
import {
  bookDetailOf,
  configureBook,
  getBookImage,
  importBook,
  importBookRaw,
  listCatalog,
  openBookOk,
  sha256Hex,
  type BookDetail,
} from './book-http-client.mts'
import {
  assertBookBasics,
  assertBookFailure,
  assertCatalogBook,
  assertHeldSource,
  assertJpegImage,
  assertNoBookLeak,
  readGrantRequests,
} from './book-http-assertions.mts'
import { createSyntheticGroup } from './projects-http-flow.mts'

export type LifecycleState = {
  group: SyntheticGroup
  book1: BookDetail
  book2: BookDetail
  book1Cover: Buffer
  book2Cover1: Buffer
  page1: Buffer
  page5: Buffer
  book1Version: number
  book2Version: number
  book2ReadGrants: number
}

type ImageBytes = { cover1: Buffer; page1: Buffer; page5: Buffer }

export function cyGroup(ctx: PermissionContext, label: string): Promise<SyntheticGroup> {
  return createSyntheticGroup(ctx, label, 'cy')
}

async function verifyFirstBook(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  pdf: Buffer,
): Promise<BookDetail> {
  const before = await listCatalog(ctx, group)
  assert.equal(before.books.length, 0, '新命名空间书架应为空')
  const raw = await importBookRaw(ctx, group, { bytes: pdf, fileName: 'six.pdf' })
  const book = bookDetailOf(raw, 201)
  assertBookBasics(book, { title: 'Synthetic Six Page Book', pageCount: 6 })
  assert.equal(book.source.sha256, sha256Hex(pdf))
  assert.equal(book.source.byteSize, pdf.length)
  assertNoBookLeak(raw, group)
  assertHeldSource(platform, book.source)
  const catalog = await listCatalog(ctx, group)
  assertCatalogBook(catalog, book)
  const opened = await openBookOk(ctx, group, book.id)
  assert.deepEqual(opened, book)
  return book
}

async function verifyCover(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  book: BookDetail,
): Promise<Buffer> {
  const cover1 = await getBookImage(ctx, group, book.id, { kind: 'cover' })
  const expectation = {
    width: 480,
    height: 640,
    page: 1,
    rotation: 0,
    orientation: 'portrait',
    version: 1,
    coverPage: 1,
    variant: 'cover' as const,
  }
  await assertJpegImage(cover1, expectation)
  assertNoBookLeak(cover1, group)
  assert.equal(readGrantRequests(platform, book.source.versionId), 1)
  const coverAgain = await getBookImage(ctx, group, book.id, { kind: 'cover' })
  assert.deepEqual(coverAgain.bytes, cover1.bytes)
  assert.equal(readGrantRequests(platform, book.source.versionId), 1, '封面图应缓存复用')
  return cover1.bytes
}

async function verifyImages(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
  book: BookDetail,
): Promise<ImageBytes> {
  const cover1 = await verifyCover(ctx, platform, group, book)
  const page1 = await getBookImage(ctx, group, book.id, { kind: 'page', page: 1 })
  await assertJpegImage(page1, {
    width: 1200,
    height: 1600,
    page: 1,
    rotation: 0,
    orientation: 'portrait',
    version: 1,
    coverPage: 1,
    variant: 'page',
  })
  assert.equal(readGrantRequests(platform, book.source.versionId), 2)
  const page1Again = await getBookImage(ctx, group, book.id, { kind: 'page', page: 1 })
  assert.deepEqual(page1Again.bytes, page1.bytes)
  assert.equal(readGrantRequests(platform, book.source.versionId), 2, '书页图应缓存复用')

  const page5 = await getBookImage(
    ctx,
    group,
    book.id,
    { kind: 'page', page: 5 },
    {
      version: 1,
      orientation: 'landscape',
      rotation: 90,
    },
  )
  await assertJpegImage(page5, {
    width: 1500,
    height: 1125,
    page: 5,
    rotation: 90,
    orientation: 'landscape',
    version: 1,
    coverPage: 1,
    variant: 'page',
  })
  assert.equal(readGrantRequests(platform, book.source.versionId), 3)
  assert.notDeepEqual(page5.bytes, page1.bytes)
  const page5Again = await getBookImage(ctx, group, book.id, { kind: 'page', page: 5 })
  assert.deepEqual(page5Again.bytes, page5.bytes)
  assert.equal(readGrantRequests(platform, book.source.versionId), 3)
  return { cover1, page1: page1.bytes, page5: page5.bytes }
}

async function verifyRepeatImport(input: {
  ctx: PermissionContext
  platform: AssetsPlatformStub
  group: SyntheticGroup
  pdf: Buffer
  first: BookDetail
  firstImages: ImageBytes
  secondImages: ImageBytes
}): Promise<{ book: BookDetail; cover: Buffer }> {
  const { ctx, platform, group, pdf, first, firstImages, secondImages } = input
  const second = await importBook(ctx, group, pdf, 'six.pdf')
  assertBookBasics(second, { title: 'Synthetic Six Page Book', pageCount: 6 })
  assert.notEqual(second.id, first.id, '重复导入应生成独立书籍')
  assert.notEqual(second.source.assetId, first.source.assetId)
  assert.notEqual(second.source.versionId, first.source.versionId)
  assert.notEqual(second.source.referenceId, first.source.referenceId)
  assert.equal(second.source.sha256, first.source.sha256)
  assertHeldSource(platform, first.source)
  assertHeldSource(platform, second.source)
  const catalog = await listCatalog(ctx, group)
  assert.equal(catalog.books.length, 2)
  assertCatalogBook(catalog, first)
  assertCatalogBook(catalog, second)
  const firstCoverAfter = await getBookImage(ctx, group, first.id, { kind: 'cover' })
  assert.deepEqual(firstCoverAfter.bytes, firstImages.cover1)
  const secondCover = await getBookImage(ctx, group, second.id, { kind: 'cover' })
  assert.deepEqual(secondCover.bytes, secondImages.cover1)
  assert.equal(secondImages.cover1.equals(firstImages.cover1), true)
  return { book: second, cover: secondCover.bytes }
}

export async function verifyBookImportAndImages(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  group: SyntheticGroup,
): Promise<LifecycleState> {
  const pdf = sixPagePdf()
  const first = await verifyFirstBook(ctx, platform, group, pdf)
  const firstImages = await verifyImages(ctx, platform, group, first)
  const repeated = await verifyRepeatImport({
    ctx,
    platform,
    group,
    pdf,
    first,
    firstImages,
    secondImages: firstImages,
  })
  const second = repeated.book
  return {
    group,
    book1: first,
    book2: second,
    book1Cover: firstImages.cover1,
    book2Cover1: repeated.cover,
    page1: firstImages.page1,
    page5: firstImages.page5,
    book1Version: first.version,
    book2Version: second.version,
    book2ReadGrants: readGrantRequests(platform, second.source.versionId),
  }
}

export async function verifyStaleConflict(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  expectedVersion: number,
): Promise<void> {
  const stale = await configureBook(ctx, group, bookId, { expectedVersion, coverPage: 2 })
  assertBookFailure(stale, {
    status: 412,
    code: 'BOOK_VERSION_CONFLICT',
    messageIncludes: ['图书版本已变化'],
  })
}
