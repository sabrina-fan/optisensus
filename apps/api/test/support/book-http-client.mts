import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { ApiResponse } from './identity-http-client.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'

export type BookPageView = {
  page: number
  excerpt: string
  rotation: number
  orientation: string
  width: number
  height: number
}

export type BookSourceView = {
  assetId: string
  versionId: string
  referenceId: string
  sha256: string
  byteSize: number
  contentType: string
  fileName: string
  state: string
  publishable: boolean
}

export type BookDetail = {
  id: string
  title: string
  author: string
  version: number
  pageCount: number
  created: string
  updated: string
  dailyEnabled: boolean
  busy: boolean
  error: string
  coverPage: number
  dailyTime: string
  nextRunAt: string | null
  originalName: string
  dailyAnchor: string
  timezone: string
  keywords: string[]
  stage: string
  pages: BookPageView[]
  source: BookSourceView
}

export type BookCatalog = {
  status: string
  books: BookDetail[]
  categories: Record<string, string>
  dailyTime: string
  timezone: string
}

export type ImageExpectation = {
  width: number
  height: number
  page: number
  rotation: number
  orientation: string
  version: number
  coverPage: number
  variant: 'cover' | 'page'
}

export function booksPath(target: Pick<SyntheticGroup, 'workspaceId' | 'workbench'>, suffix = ''): string {
  return `/v1/workbench/workspaces/${target.workspaceId}/workbenches/${target.workbench}/books${suffix}`
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function importBookRaw(
  ctx: PermissionContext,
  group: SyntheticGroup,
  input: { bytes: Buffer; fileName: string; contentType?: string; cookie?: string },
): Promise<ApiResponse> {
  return ctx.client.request(booksPath(group), {
    method: 'POST',
    cookie: input.cookie ?? group.account.cookie,
    rawBody: input.bytes,
    headers: {
      'Content-Type': input.contentType ?? 'application/pdf',
      'X-Filename': encodeURIComponent(input.fileName),
    },
  })
}

function assertNoResearchFields(book: BookDetail): void {
  for (const field of ['researchSource', 'researchSources']) {
    assert.ok(!Object.hasOwn(book, field), `图书响应不应暴露暂未开发的 ${field}`)
  }
}

export function bookDetailOf(response: ApiResponse, expectedStatus = 200): BookDetail {
  assert.equal(response.status, expectedStatus, `图书响应异常: ${response.text}`)
  const body = response.body as { status?: string; book?: BookDetail }
  assert.equal(body.status, 'ok')
  assert.ok(body.book, '响应应包含 book')
  assertNoResearchFields(body.book)
  return body.book
}

export async function importBook(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bytes: Buffer,
  fileName: string,
): Promise<BookDetail> {
  return bookDetailOf(await importBookRaw(ctx, group, { bytes, fileName }), 201)
}

export async function listCatalog(
  ctx: PermissionContext,
  group: SyntheticGroup,
  cookie?: string,
): Promise<BookCatalog> {
  const response = await ctx.client.request(booksPath(group), { cookie: cookie ?? group.account.cookie })
  assert.equal(response.status, 200, `书架响应异常: ${response.text}`)
  const catalog = response.body as BookCatalog
  for (const entry of catalog.books) assertNoResearchFields(entry)
  return catalog
}

export async function openBook(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  cookie?: string,
): Promise<ApiResponse> {
  return ctx.client.request(booksPath(group, `/${bookId}`), { cookie: cookie ?? group.account.cookie })
}

export async function openBookOk(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  cookie?: string,
): Promise<BookDetail> {
  return bookDetailOf(await openBook(ctx, group, bookId, cookie))
}

export async function configureBook(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  body: Record<string, unknown>,
  options: { cookie?: string; settingsRoute?: boolean } = {},
): Promise<ApiResponse> {
  const suffix = options.settingsRoute ? `/${bookId}/settings` : `/${bookId}`
  return ctx.client.request(booksPath(group, suffix), {
    method: options.settingsRoute ? 'POST' : 'PATCH',
    cookie: options.cookie ?? group.account.cookie,
    body,
  })
}

export async function configureBookOk(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  body: Record<string, unknown>,
  options: { cookie?: string; settingsRoute?: boolean } = {},
): Promise<BookDetail> {
  return bookDetailOf(await configureBook(ctx, group, bookId, body, options))
}

export function imageQueryString(query: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, String(value))
  }
  const text = search.toString()
  return text.length > 0 ? `?${text}` : ''
}

export async function getBookImage(
  ctx: PermissionContext,
  group: SyntheticGroup,
  bookId: string,
  target: { kind: 'page'; page: number | string } | { kind: 'cover' },
  query: Record<string, string | number | undefined> = {},
): Promise<ApiResponse> {
  const suffix =
    target.kind === 'cover'
      ? `/${bookId}/cover`
      : `/${bookId}/pages/${encodeURIComponent(String(target.page))}/image`
  return ctx.client.request(booksPath(group, suffix) + imageQueryString(query), {
    cookie: group.account.cookie,
  })
}
