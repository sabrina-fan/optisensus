import { createHash } from 'node:crypto'
import type { AccessResult } from './access-policy.js'
import type { BookGatewayContext } from './book-asset-gateway.js'
import type { BookErrorCode } from './books/errors.js'
import { BookError } from './books/errors.js'
import type { BookImageQuery } from './books/policy.js'
import type {
  BookPageImageRecord,
  BookPageRecord,
  BookRecord,
  BookScope,
  RenderedPage,
} from './books/types.js'

export type BookHttpScope = {
  userId: string
  workspaceId: string
  ownerNamespace: string
  workbench: 'cy'
}

export const BAD_BOOK_FILE_MESSAGE = '请导入150MB以内的PDF。'

export const bookFailureByCode: Readonly<Record<BookErrorCode, { status: number; message: string }>> = {
  INVALID_BOOK_INPUT: { status: 400, message: '请求参数不合法' },
  BOOK_WORKBENCH_FORBIDDEN: { status: 403, message: '图书仅属于 CY 工作台' },
  BOOK_NOT_FOUND: { status: 404, message: '图书不存在或无权访问' },
  BOOK_VERSION_CONFLICT: { status: 412, message: '图书版本已变化，请刷新后重试。' },
  BOOK_PDF_FILE_INVALID: { status: 400, message: BAD_BOOK_FILE_MESSAGE },
  BOOK_PDF_ENCRYPTED: { status: 422, message: '请先提供可直接打开的PDF。' },
  BOOK_PDF_CORRUPT: { status: 422, message: 'PDF 文件损坏或格式不受支持，无法解析。' },
  BOOK_PDF_UNSUPPORTED: { status: 422, message: 'PDF 文件包含暂不支持的格式或加密方式。' },
  BOOK_PDF_PAGE_COUNT_INVALID: { status: 422, message: 'PDF页数需要在1至1500页之间。' },
  BOOK_PAGE_BAD: { status: 422, message: 'PDF 书页损坏或格式无效。' },
  BOOK_PAGE_OUT_OF_RANGE: { status: 400, message: '页码超出范围。' },
  BOOK_PAGE_DIRECTION_MISMATCH: { status: 409, message: '书页方向不符。' },
  BOOK_SOURCE_VERSION_MISMATCH: { status: 409, message: '书籍引用的 PDF 版本与登记版本不一致。' },
  BOOK_SOURCE_UNAVAILABLE: { status: 503, message: '无法读取书籍源 PDF，请稍后重试。' },
  BOOK_SOURCE_REGISTRATION_FAILED: { status: 409, message: '素材引用登记失败，请稍后重试。' },
  BOOK_IMPORT_FAILED: { status: 500, message: 'PDF 导入失败，请稍后重试。' },
}

export function bookScopeOf(scope: BookHttpScope): BookScope {
  return {
    workspaceId: scope.workspaceId,
    ownerNamespace: scope.ownerNamespace,
    workbench: scope.workbench,
  }
}

export function bookGatewayContext(scope: BookHttpScope, bookId: string): BookGatewayContext {
  return { scope: bookScopeOf(scope), userId: scope.userId, bookId }
}

export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function defaultKeywords(title: string): string[] {
  if (title.includes('宠物')) return ['AI 宠物经济 书', 'AI 副业 书', '一人公司 书']
  return [`${title} 书`]
}

export function uploadBytes(body: unknown): Buffer {
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  return Buffer.alloc(0)
}

export function pageOutOfRange(page: number, pageCount: number): BookError {
  return new BookError('BOOK_PAGE_OUT_OF_RANGE', `页码超出范围：第 ${page} 页无效（共 ${pageCount} 页）。`)
}

export function pageNotFound(page: number): BookError {
  return new BookError('BOOK_PAGE_OUT_OF_RANGE', `页码超出范围：第 ${page} 页无效。`)
}

export function assertPageDirection(meta: BookPageRecord, query: BookImageQuery, page: number): void {
  if (query.orientation !== undefined && query.orientation !== meta.orientation) {
    throw new BookError(
      'BOOK_PAGE_DIRECTION_MISMATCH',
      `第 ${page} 页方向不符：该页为 ${meta.orientation}，请求为 ${query.orientation}。`,
    )
  }
  if (query.rotation !== undefined && query.rotation !== meta.rotation) {
    throw new BookError(
      'BOOK_PAGE_DIRECTION_MISMATCH',
      `第 ${page} 页旋转角度不符：该页为 ${meta.rotation}°，请求为 ${query.rotation}°。`,
    )
  }
}

export function assertRenderedMeta(meta: BookPageRecord, rendered: RenderedPage, page: number): void {
  const consistent =
    rendered.rotation === meta.rotation &&
    rendered.orientation === meta.orientation &&
    Math.abs(rendered.sourceWidth - meta.width) < 0.5 &&
    Math.abs(rendered.sourceHeight - meta.height) < 0.5
  if (!consistent) {
    throw new BookError('BOOK_SOURCE_VERSION_MISMATCH', `第 ${page} 页与导入时记录的页面元数据不一致。`)
  }
}

export function bookImageResult(
  book: BookRecord,
  image: BookPageImageRecord,
  meta: BookPageRecord,
): AccessResult {
  return {
    status: 200,
    body: image.data,
    contentType: image.contentType,
    headers: {
      'X-Content-Type-Options': 'nosniff',
      'X-Book-Version': String(book.version),
      'X-Book-Cover-Page': String(book.coverPage),
      'X-Book-Page': String(image.page),
      'X-Page-Number': String(image.page),
      'X-Page-Variant': image.variant,
      'X-Page-Rotation': String(meta.rotation),
      'X-Page-Orientation': meta.orientation,
      'X-Image-Width': String(image.width),
      'X-Image-Height': String(image.height),
    },
  }
}
