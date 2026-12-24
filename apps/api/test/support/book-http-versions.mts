import assert from 'node:assert/strict'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  configureBook,
  configureBookOk,
  getBookImage,
  openBookOk,
  type BookDetail,
} from './book-http-client.mts'
import {
  assertBookFailure,
  assertHeldSource,
  assertJpegImage,
  readGrantRequests,
} from './book-http-assertions.mts'
import type { LifecycleState } from './book-http-lifecycle.mts'

export type VersionedState = LifecycleState & {
  book1Updated: BookDetail
  book2Updated: BookDetail
  book2Cover3: Buffer
  book2Cover5: Buffer
  book2Page5: Buffer
}

export type RestoredExpectations = {
  group: SyntheticGroup
  book1: BookDetail
  book2: BookDetail
  book1Cover: Buffer
  book2Cover: Buffer
  page5: Buffer
}

async function assertThirdCoverAndFirstUnchanged(
  ctx: PermissionContext,
  group: SyntheticGroup,
  state: LifecycleState,
): Promise<Buffer> {
  const cover3Response = await getBookImage(ctx, group, state.book2.id, { kind: 'cover' })
  await assertJpegImage(cover3Response, {
    width: 480,
    height: 640,
    page: 3,
    rotation: 0,
    orientation: 'portrait',
    version: 2,
    coverPage: 3,
    variant: 'cover',
  })
  const cover3 = cover3Response.bytes
  assert.equal(cover3.equals(state.book1Cover), false)
  const firstCover = await getBookImage(ctx, group, state.book1.id, { kind: 'cover' })
  await assertJpegImage(firstCover, {
    width: 480,
    height: 640,
    page: 1,
    rotation: 0,
    orientation: 'portrait',
    version: 1,
    coverPage: 1,
    variant: 'cover',
  })
  assert.deepEqual(firstCover.bytes, state.book1Cover)
  return cover3
}

export async function verifySeparateCoverChange(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  state: LifecycleState,
): Promise<{ book2Updated: BookDetail; cover3: Buffer; cover5: Buffer }> {
  const { group, book1, book2 } = state
  const changed = await configureBookOk(ctx, group, book2.id, {
    expectedVersion: 1,
    coverPage: 3,
  })
  assert.equal(changed.version, 2)
  assert.equal(changed.coverPage, 3)
  assert.equal(changed.title, book2.title)
  const firstAfter = await openBookOk(ctx, group, book1.id)
  assert.equal(firstAfter.version, 1)
  assert.equal(firstAfter.coverPage, 1)
  const cover3 = await assertThirdCoverAndFirstUnchanged(ctx, group, state)
  const covers = await configureBookOk(ctx, group, book2.id, {
    expectedVersion: 2,
    coverPage: 5,
  })
  assert.equal(covers.version, 3)
  assert.equal(covers.coverPage, 5)
  const cover5Response = await getBookImage(ctx, group, book2.id, { kind: 'cover' })
  await assertJpegImage(cover5Response, {
    width: 480,
    height: 360,
    page: 5,
    rotation: 90,
    orientation: 'landscape',
    version: 3,
    coverPage: 5,
    variant: 'cover',
  })
  const cover5 = cover5Response.bytes
  assert.equal(cover5.equals(cover3), false)
  assert.equal(cover5.equals(state.book1Cover), false)
  const page5Response = await getBookImage(ctx, group, book2.id, { kind: 'page', page: 5 })
  await assertJpegImage(page5Response, {
    width: 1500,
    height: 1125,
    page: 5,
    rotation: 90,
    orientation: 'landscape',
    version: 3,
    coverPage: 5,
    variant: 'page',
  })
  assert.deepEqual(page5Response.bytes, state.page5)
  assertHeldSource(platform, book2.source)
  return { book2Updated: covers, cover3, cover5 }
}

function assertUpdatedSettings(updated: BookDetail, book1: BookDetail): void {
  assert.equal(updated.version, 2)
  assert.equal(updated.title, '新书名')
  assert.equal(updated.dailyEnabled, true)
  assert.equal(updated.dailyTime, '09:30')
  assert.deepEqual(updated.keywords, ['关键词甲', '关键词乙'])
  assert.equal(updated.coverPage, 1)
  assert.equal(updated.author, book1.author)
  assert.match(String(updated.nextRunAt), /^\d{4}-\d{2}-\d{2}T09:30:00\+08:00$/u)
}

export async function verifySettingsAndConflicts(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  state: LifecycleState,
  book2Updated: BookDetail,
): Promise<BookDetail> {
  const { group, book1 } = state
  const beforeGrants = readGrantRequests(platform, book1.source.versionId)
  const updated = await configureBookOk(
    ctx,
    group,
    book1.id,
    {
      expectedVersion: 1,
      title: '新书名',
      dailyEnabled: true,
      dailyTime: '09:30',
      keywords: ['关键词甲', '关键词乙'],
    },
    { settingsRoute: true },
  )
  assertUpdatedSettings(updated, book1)
  const cover = await getBookImage(ctx, group, book1.id, { kind: 'cover' })
  await assertJpegImage(cover, {
    width: 480,
    height: 640,
    page: 1,
    rotation: 0,
    orientation: 'portrait',
    version: 2,
    coverPage: 1,
    variant: 'cover',
  })
  assert.deepEqual(cover.bytes, state.book1Cover)
  assert.equal(readGrantRequests(platform, book1.source.versionId), beforeGrants)
  const stale = await configureBook(ctx, group, book1.id, { expectedVersion: 1, title: '过期覆盖' })
  assertBookFailure(stale, {
    status: 412,
    code: 'BOOK_VERSION_CONFLICT',
    messageIncludes: ['图书版本已变化'],
  })
  const outOfRange = await configureBook(ctx, group, book2Updated.id, {
    expectedVersion: 3,
    coverPage: 7,
  })
  assertBookFailure(outOfRange, {
    status: 400,
    code: 'BOOK_PAGE_OUT_OF_RANGE',
    messageIncludes: ['封面页码无效', '第 7 页', '共 6 页'],
  })
  const persisted = await openBookOk(ctx, group, book2Updated.id)
  assert.equal(persisted.version, 3)
  assert.equal(persisted.coverPage, 5)
  return updated
}

async function verifyAcceptedPage5(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  page5: Buffer,
): Promise<void> {
  const accepted = await getBookImage(
    ctx,
    group,
    bookId,
    { kind: 'page', page: 5 },
    {
      version: 3,
      orientation: 'landscape',
      rotation: 90,
    },
  )
  await assertJpegImage(accepted, {
    width: 1500,
    height: 1125,
    page: 5,
    rotation: 90,
    orientation: 'landscape',
    version: 3,
    coverPage: 5,
    variant: 'page',
  })
  assert.deepEqual(accepted.bytes, page5)
}

export async function verifyImageRejections(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  state: LifecycleState,
  book2Updated: BookDetail,
  page5: Buffer,
): Promise<void> {
  const { group } = state
  const grants = readGrantRequests(platform, book2Updated.source.versionId)
  const stale = await getBookImage(
    ctx,
    group,
    book2Updated.id,
    { kind: 'page', page: 5 },
    {
      version: 1,
    },
  )
  assertBookFailure(stale, {
    status: 412,
    code: 'BOOK_VERSION_CONFLICT',
    messageIncludes: ['图书版本已变化'],
  })
  await verifyAcceptedPage5(ctx, group, book2Updated.id, page5)
  await assertDirectionRejections(ctx, group, book2Updated.id)
  await assertRangeRejections(ctx, group, book2Updated.id)
  const coverStale = await getBookImage(ctx, group, book2Updated.id, { kind: 'cover' }, { version: 2 })
  assertBookFailure(coverStale, {
    status: 412,
    code: 'BOOK_VERSION_CONFLICT',
    messageIncludes: ['图书版本已变化'],
  })
  const coverDirection = await getBookImage(
    ctx,
    group,
    book2Updated.id,
    { kind: 'cover' },
    {
      orientation: 'portrait',
    },
  )
  assertBookFailure(coverDirection, {
    status: 409,
    code: 'BOOK_PAGE_DIRECTION_MISMATCH',
    messageIncludes: ['第 5 页', 'portrait', 'landscape'],
  })
  assert.equal(readGrantRequests(platform, book2Updated.source.versionId), grants)
}

async function assertDirectionRejections(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
): Promise<void> {
  const target = { kind: 'page' as const, page: 5 }
  const orientation = await getBookImage(ctx, group, bookId, target, { orientation: 'portrait' })
  assertBookFailure(orientation, {
    status: 409,
    code: 'BOOK_PAGE_DIRECTION_MISMATCH',
    messageIncludes: ['第 5 页', 'portrait', 'landscape'],
    forbiddenTexts: [group.workspaceId, group.namespace],
  })
  const rotation = await getBookImage(ctx, group, bookId, target, { rotation: 0 })
  assertBookFailure(rotation, {
    status: 409,
    code: 'BOOK_PAGE_DIRECTION_MISMATCH',
    messageIncludes: ['第 5 页', '90', '0'],
  })
}

async function assertRangeRejections(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
): Promise<void> {
  for (const [page, label] of [
    [7, '第 7 页'],
    [0, '第 0 页'],
  ] as const) {
    const response = await getBookImage(ctx, group, bookId, { kind: 'page', page })
    assertBookFailure(response, {
      status: 400,
      code: 'BOOK_PAGE_OUT_OF_RANGE',
      messageIncludes: ['页码超出范围', label, '共 6 页'],
    })
  }
  const invalid = await getBookImage(ctx, group, bookId, { kind: 'page', page: 'abc' })
  assertBookFailure(invalid, { status: 400, code: 'INVALID_BOOK_INPUT' })
}

export async function verifyBookRestored(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  expected: RestoredExpectations,
): Promise<void> {
  const { group, book1, book2 } = expected
  const opened1 = await openBookOk(ctx, group, book1.id)
  assert.equal(opened1.title, '新书名')
  assert.equal(opened1.version, 2)
  assert.equal(opened1.coverPage, 1)
  const opened2 = await openBookOk(ctx, group, book2.id)
  assert.equal(opened2.version, 3)
  assert.equal(opened2.coverPage, 5)
  assertHeldSource(platform, book1.source)
  assertHeldSource(platform, book2.source)
  await verifyRestoredImages(ctx, platform, expected)
}

async function verifyRestoredImages(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  expected: RestoredExpectations,
): Promise<void> {
  const { group, book1, book2 } = expected
  const grants2 = readGrantRequests(platform, book2.source.versionId)
  const cover2 = await getBookImage(ctx, group, book2.id, { kind: 'cover' })
  await assertJpegImage(cover2, {
    width: 480,
    height: 360,
    page: 5,
    rotation: 90,
    orientation: 'landscape',
    version: 3,
    coverPage: 5,
    variant: 'cover',
  })
  assert.deepEqual(cover2.bytes, expected.book2Cover)
  assert.equal(readGrantRequests(platform, book2.source.versionId), grants2)
  const page5 = await getBookImage(ctx, group, book2.id, { kind: 'page', page: 5 })
  assert.deepEqual(page5.bytes, expected.page5)
  assert.equal(readGrantRequests(platform, book2.source.versionId), grants2)
  const grants1 = readGrantRequests(platform, book1.source.versionId)
  const cover1 = await getBookImage(ctx, group, book1.id, { kind: 'cover' })
  assert.deepEqual(cover1.bytes, expected.book1Cover)
  assert.equal(readGrantRequests(platform, book1.source.versionId), grants1)
  const page6 = await getBookImage(ctx, group, book1.id, { kind: 'page', page: 6 })
  await assertJpegImage(page6, {
    width: 1200,
    height: 1600,
    page: 6,
    rotation: 0,
    orientation: 'portrait',
    version: 2,
    coverPage: 1,
    variant: 'page',
  })
  assert.equal(readGrantRequests(platform, book1.source.versionId), grants1 + 1)
}
