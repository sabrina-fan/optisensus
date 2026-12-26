import assert from 'node:assert/strict'
import { loadImage } from '@napi-rs/canvas'
import type { ApiResponse } from './identity-http-client.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { BookDetail, BookSourceView, ImageExpectation } from './book-http-client.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type FailureExpectation = {
  status: number
  code: string
  messageIncludes?: readonly string[]
  forbiddenTexts?: readonly string[]
}

export function assertBookFailure(response: ApiResponse, expected: FailureExpectation): void {
  assert.equal(response.status, expected.status, `错误状态不符: ${response.text}`)
  const body = response.body as Record<string, unknown>
  assert.deepEqual(Object.keys(body).sort(), ['code', 'message'])
  assert.equal(body.code, expected.code)
  assert.equal(typeof body.message, 'string')
  for (const text of expected.messageIncludes ?? []) {
    assert.ok(String(body.message).includes(text), `错误消息应包含“${text}”: ${response.text}`)
  }
  assert.ok(!response.text.includes('Failed to fetch'))
  for (const text of expected.forbiddenTexts ?? []) {
    assert.ok(!response.text.includes(text), `错误响应不得泄露 ${text}`)
  }
}

export function assertNoBookLeak(response: ApiResponse, group: SyntheticGroup, extra: string[] = []): void {
  const forbidden = [
    group.workspaceId,
    group.namespace,
    'ownerNamespace',
    'owner_namespace',
    'createdByUserId',
  ]
  for (const text of [...forbidden, ...extra]) {
    assert.ok(!response.text.includes(text), `响应不得泄露内部字段或标识 ${text}`)
  }
  assert.ok(!response.text.includes('versionLinkId'))
  assert.ok(!response.text.includes('holderId'))
}

export function assertHeldSource(platform: AssetsPlatformStub, source: BookSourceView): void {
  const libraryHolder = `asset:${source.assetId}`
  const referenceHolder = `ref:${source.referenceId}`
  const holds = platform.activeHolds(source.versionId)
  assert.equal(holds.length, 2, `平台应保留两个有效持有: ${holds.join(', ')}`)
  assert.ok(holds.includes(libraryHolder))
  assert.ok(holds.includes(referenceHolder))
  assert.ok(platform.isHeld(source.versionId, libraryHolder))
  assert.ok(platform.isHeld(source.versionId, referenceHolder))
  assert.equal(platform.version(source.versionId)?.status, 'ready')
}

export function readGrantRequests(platform: AssetsPlatformStub, versionId: string): number {
  return platform
    .requestsFor(versionId)
    .filter((entry) => entry.method === 'POST' && entry.pathname.endsWith('/read-grants')).length
}

export async function bookImageDimensions(bytes: Buffer) {
  const { width, height } = await loadImage(bytes)
  return { width, height }
}

export async function assertJpegImage(response: ApiResponse, expected: ImageExpectation): Promise<void> {
  assert.equal(response.status, 200, `图片响应异常: ${response.text}`)
  const contentType = response.headers.get('content-type') ?? ''
  assert.ok(contentType.startsWith('image/jpeg'), `响应类型应为 image/jpeg: ${contentType}`)
  assert.deepEqual([...response.bytes.subarray(0, 3)], [0xff, 0xd8, 0xff])
  const image = await bookImageDimensions(response.bytes)
  assert.equal(image.width, expected.width)
  assert.equal(image.height, expected.height)
  const header = (name: string): string => response.headers.get(name) ?? ''
  assert.equal(header('x-book-version'), String(expected.version))
  assert.equal(header('x-book-cover-page'), String(expected.coverPage))
  assert.equal(header('x-page-number'), String(expected.page))
  assert.equal(header('x-page-variant'), expected.variant)
  assert.equal(header('x-page-rotation'), String(expected.rotation))
  assert.equal(header('x-page-orientation'), expected.orientation)
  assert.equal(header('x-image-width'), String(expected.width))
  assert.equal(header('x-image-height'), String(expected.height))
  assert.equal(response.headers.get('cache-control'), 'no-store')
}

function pageAt(book: BookDetail, index: number): BookDetail['pages'][number] {
  const page = book.pages[index]
  assert.ok(page, `缺少第 ${index + 1} 页`)
  return page
}

function assertBookPages(book: BookDetail, pageCount: number): void {
  assert.equal(book.pages.length, pageCount)
  const first = pageAt(book, 0)
  const fifth = pageAt(book, 4)
  assert.equal(first.page, 1)
  assert.equal(first.rotation, 0)
  assert.equal(first.orientation, 'portrait')
  assert.equal(first.width, 600)
  assert.equal(first.height, 800)
  assert.equal(fifth.rotation, 90)
  assert.equal(fifth.orientation, 'landscape')
  assert.equal(fifth.width, 800)
  assert.equal(fifth.height, 600)
  assert.ok(first.excerpt.includes('Synthetic page 1 content'))
}

function assertBookSource(source: BookDetail['source']): void {
  assert.equal(source.contentType, 'application/pdf')
  assert.equal(source.fileName, 'six.pdf')
  assert.equal(source.state, 'active')
  assert.equal(source.publishable, true)
  assert.equal(source.versionId.length > 0, true)
  assert.equal(source.referenceId.length > 0, true)
  assert.equal(source.assetId.length > 0, true)
}

export function assertBookBasics(book: BookDetail, expected: { title: string; pageCount: number }): void {
  assert.match(book.id, /^[0-9a-f]{16}$/u)
  assert.equal(book.title, expected.title)
  assert.equal(book.version, 1)
  assert.equal(book.pageCount, expected.pageCount)
  assert.equal(book.coverPage, 1)
  assert.equal(book.dailyEnabled, false)
  assert.equal(book.dailyTime, '08:00')
  assert.equal(book.nextRunAt, null)
  assert.equal(book.timezone, 'Asia/Shanghai')
  assert.equal(book.stage, 'ideas')
  assert.equal(book.busy, false)
  assert.equal(book.error, '')
  assert.equal(book.originalName, 'six.pdf')
  assert.equal(book.author, 'Synthetic Author')
  assert.ok(!Number.isNaN(Date.parse(book.created)))
  assert.ok(book.created.endsWith('+08:00'))
  assertBookPages(book, expected.pageCount)
  assertBookSource(book.source)
}

export function assertCatalogBook(
  catalog: { books: BookDetail[]; categories: Record<string, string>; dailyTime: string; timezone: string },
  expected: BookDetail,
): void {
  assert.equal(catalog.dailyTime, '08:00')
  assert.equal(catalog.timezone, 'Asia/Shanghai')
  assert.deepEqual(catalog.categories, {
    code: '纯代码动画',
    mixed: '代码动画＋实拍',
    live: '纯实拍',
    pages: '配音＋书页展示',
  })
  const listed = catalog.books.find((entry) => entry.id === expected.id)
  assert.ok(listed, '书架应包含书籍')
  assert.equal(listed.title, expected.title)
  assert.equal(listed.version, expected.version)
  assert.equal(listed.pageCount, expected.pageCount)
  assert.equal(listed.coverPage, expected.coverPage)
}
