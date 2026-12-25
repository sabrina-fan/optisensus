import { randomBytes } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import type { AccessResult } from './access-policy.js'
import { AccessGuard } from './access-guard.js'
import { BookAssetGateway } from './book-asset-gateway.js'
import { BookDatabaseService } from './book-database.service.js'
import { BookStudioViewService } from './book-studio-view.service.js'
import {
  assertPageDirection,
  assertRenderedMeta,
  BAD_BOOK_FILE_MESSAGE,
  bookFailureByCode,
  bookGatewayContext,
  bookImageResult,
  bookScopeOf,
  defaultKeywords,
  pageNotFound,
  pageOutOfRange,
  sha256Hex,
  uploadBytes,
} from './book-http-support.js'
import { BookError } from './books/errors.js'
import { inspectPdf, MAX_PDF_BYTES, renderPdfPage, resolveBookTitle } from './books/pdf.js'
import {
  isBookId,
  parseBookFileName,
  parseBookImageQuery,
  parseConfigureBookBody,
  parseEmptyQuery,
  parsePageParam,
  type BookImageQuery,
  type BookParseResult,
} from './books/policy.js'
import type {
  BookDetailRecord,
  BookPageImageRecord,
  BookPageRecord,
  BookRecord,
  BookSourceRecord,
  RenderedPage,
} from './books/types.js'
import { bookCatalogView } from './books/views.js'
import { WorkbenchAccessService, type AuthorizedWorkbenchScope } from './workbench-access.service.js'

export type BookRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

type ImageVariant = 'cover' | 'page'
type ServiceScope = AuthorizedWorkbenchScope & { workbench: 'cy' }

@Injectable()
export class BookService {
  private readonly guard = new AccessGuard()

  constructor(
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
    @Inject(BookDatabaseService) private readonly database: BookDatabaseService,
    @Inject(BookAssetGateway) private readonly gateway: BookAssetGateway,
    @Inject(BookStudioViewService) private readonly studioView: BookStudioViewService,
  ) {}

  async listBooks(route: BookRoute, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'list_books', false, async (scope) => {
      this.parse(parseEmptyQuery(query), scope, 'list_books')
      const store = await this.database.store()
      const books = await store.list(bookScopeOf(scope))
      return { status: 200, body: bookCatalogView(books) }
    })
  }

  async openBook(route: BookRoute, bookId: string): Promise<AccessResult> {
    return this.withScope(route, 'open_book', false, async (scope) => {
      this.requireBookId(scope, 'open_book', bookId)
      const store = await this.database.store()
      const detail = await store.detail(bookScopeOf(scope), bookId)
      if (!detail) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
      return {
        status: 200,
        body: { status: 'ok', book: await this.studioView.view(scope, detail) },
      }
    })
  }

  async configureBook(route: BookRoute, bookId: string, body: unknown): Promise<AccessResult> {
    return this.withScope(route, 'configure_book', true, async (scope) => {
      this.requireBookId(scope, 'configure_book', bookId)
      const input = this.parse(parseConfigureBookBody(body), scope, 'configure_book')
      const store = await this.database.store()
      const book = await store.configure(bookScopeOf(scope), bookId, input)
      const detail = await store.detail(bookScopeOf(scope), bookId)
      if (!detail) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
      this.audit(scope, 'configure_book', book.id, book.version)
      return {
        status: 200,
        body: { status: 'ok', book: await this.studioView.view(scope, detail) },
      }
    })
  }

  async importBook(
    route: BookRoute,
    body: unknown,
    fileNameHeader: string | undefined,
  ): Promise<AccessResult> {
    return this.withScope(route, 'import_book', true, async (scope) => {
      const bytes = uploadBytes(body)
      const fileName = parseBookFileName(fileNameHeader)
      if (!fileName.toLowerCase().endsWith('.pdf') || bytes.length === 0 || bytes.length > MAX_PDF_BYTES) {
        throw new BookError('BOOK_PDF_FILE_INVALID', BAD_BOOK_FILE_MESSAGE)
      }
      const inspection = await inspectPdf(bytes, fileName)
      const title = resolveBookTitle(inspection.metadataTitle, fileName)
      const now = new Date()
      const bookId = randomBytes(8).toString('hex')
      const context = bookGatewayContext(scope, bookId)
      const source = await this.gateway.registerSource({ context, bytes, fileName, title })
      const book = await this.persistImportedBook(scope, {
        id: bookId,
        title,
        fileName,
        inspection,
        source,
        now,
      })
      this.audit(scope, 'import_book', book.id, book.version)
      const view = await this.studioView.view(scope, { book, pages: inspection.pages }, null)
      return {
        status: 201,
        body: { status: 'ok', book: view },
      }
    })
  }

  private async persistImportedBook(
    scope: ServiceScope,
    params: {
      id: string
      title: string
      fileName: string
      inspection: Awaited<ReturnType<typeof inspectPdf>>
      source: BookSourceRecord
      now: Date
    },
  ): Promise<BookRecord> {
    const { id, title, fileName, inspection, source, now } = params
    const store = await this.database.store()
    try {
      return await store.create({
        scope: bookScopeOf(scope),
        id,
        title,
        originalName: fileName,
        author: inspection.author,
        pageCount: inspection.pageCount,
        dailyAnchor: now,
        keywords: defaultKeywords(title),
        source,
        createdByUserId: scope.userId,
        now,
        pages: inspection.pages,
      })
    } catch (error) {
      await this.gateway.discardSource(bookGatewayContext(scope, id), source).catch(() => undefined)
      if (error instanceof BookError) throw error
      throw new BookError('BOOK_IMPORT_FAILED', 'PDF 导入失败，请稍后重试。')
    }
  }

  async getPageImage(
    route: BookRoute,
    bookId: string,
    pageRaw: string,
    query: unknown,
  ): Promise<AccessResult> {
    return this.withScope(route, 'read_book_page_image', false, async (scope) => {
      this.requireBookId(scope, 'read_book_page_image', bookId)
      const page = parsePageParam(pageRaw)
      if (page === undefined) throw new BookError('INVALID_BOOK_INPUT', '请求参数不合法')
      return this.serveImage(scope, 'read_book_page_image', bookId, {
        variant: 'page',
        page,
        query,
      })
    })
  }

  async getCoverImage(route: BookRoute, bookId: string, query: unknown): Promise<AccessResult> {
    return this.withScope(route, 'read_book_cover_image', false, async (scope) => {
      this.requireBookId(scope, 'read_book_cover_image', bookId)
      return this.serveImage(scope, 'read_book_cover_image', bookId, {
        variant: 'cover',
        page: undefined,
        query,
      })
    })
  }

  private async serveImage(
    scope: ServiceScope,
    action: string,
    bookId: string,
    selection: { variant: ImageVariant; page: number | undefined; query: unknown },
  ): Promise<AccessResult> {
    const query = this.parse(parseBookImageQuery(selection.query), scope, action)
    const store = await this.database.store()
    const detail = await store.detail(bookScopeOf(scope), bookId)
    if (!detail) throw new BookError('BOOK_NOT_FOUND', '图书不存在或无权访问')
    const page = selection.variant === 'cover' ? detail.book.coverPage : (selection.page ?? 0)
    if (page < 1 || page > detail.book.pageCount) {
      throw pageOutOfRange(page, detail.book.pageCount)
    }
    this.assertVersion(detail.book, query)
    const meta = detail.pages.find((entry) => entry.page === page)
    if (!meta) throw pageNotFound(page)
    assertPageDirection(meta, query, page)
    const cached = await store.findPageImage({ bookId, page, variant: selection.variant })
    if (cached) return bookImageResult(detail.book, cached, meta)
    const image = await this.generateImage(scope, detail, {
      page,
      variant: selection.variant,
      meta,
    })
    return bookImageResult(detail.book, image, meta)
  }

  private assertVersion(book: BookRecord, query: BookImageQuery): void {
    if (query.version === undefined || query.version === book.version) return
    throw new BookError(
      'BOOK_VERSION_CONFLICT',
      `图书版本已变化：当前版本为 ${book.version}，请求版本为 ${query.version}。`,
    )
  }

  private async generateImage(
    scope: ServiceScope,
    detail: BookDetailRecord,
    target: { page: number; variant: ImageVariant; meta: BookPageRecord },
  ): Promise<BookPageImageRecord> {
    const bytes = await this.gateway.readSource(bookGatewayContext(scope, detail.book.id), detail.book.source)
    const rendered = await this.renderTarget(bytes, target.page, target.variant)
    assertRenderedMeta(target.meta, rendered, target.page)
    const store = await this.database.store()
    return store.savePageImage({
      bookId: detail.book.id,
      page: target.page,
      variant: target.variant,
      width: rendered.width,
      height: rendered.height,
      sha256: sha256Hex(rendered.bytes),
      byteSize: rendered.bytes.length,
      data: rendered.bytes,
    })
  }

  private async renderTarget(bytes: Buffer, page: number, variant: ImageVariant): Promise<RenderedPage> {
    try {
      return await renderPdfPage(bytes, page, variant === 'cover' ? 'cover' : 'page')
    } catch (error) {
      if (error instanceof BookError) throw error
      throw new BookError('BOOK_PAGE_BAD', `第 ${page} 页渲染失败，页面可能已损坏。`)
    }
  }

  private async withScope<T extends AccessResult>(
    route: BookRoute,
    action: string,
    writable: boolean,
    operation: (scope: ServiceScope) => Promise<T>,
  ): Promise<T> {
    const authorized = await this.workbench.authorizeScope(
      route.workspaceId,
      route.workbench,
      route.cookieHeader,
      action,
      writable,
    )
    if (authorized.workbench !== 'cy') {
      this.guard.deny(
        action,
        'book_workbench_forbidden',
        {
          userId: authorized.userId,
          workspaceId: authorized.workspaceId,
          workbench: authorized.workbench,
        },
        { code: 'BOOK_WORKBENCH_FORBIDDEN', message: '图书仅属于 CY 工作台', status: 403 },
      )
    }
    const scope: ServiceScope = { ...authorized, workbench: 'cy' }
    try {
      return await operation(scope)
    } catch (error) {
      if (!(error instanceof BookError)) throw error
      const failure = bookFailureByCode[error.code]
      return this.guard.deny(
        action,
        'book_rule',
        {
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          workbench: scope.workbench,
          code: error.code,
        },
        { code: error.code, status: failure.status, message: error.message || failure.message },
      )
    }
  }

  private requireBookId(scope: ServiceScope, action: string, bookId: string): void {
    if (isBookId(bookId)) return
    this.guard.deny(
      action,
      'book_not_found',
      { userId: scope.userId, workspaceId: scope.workspaceId, workbench: scope.workbench },
      { code: 'BOOK_NOT_FOUND', message: '图书不存在或无权访问', status: 404 },
    )
  }

  private parse<T>(parsed: BookParseResult<T>, scope: ServiceScope, action: string): T {
    if (parsed.ok) return parsed.value
    return this.guard.deny(
      action,
      parsed.tampered ? 'identity_tampering' : 'invalid_book_input',
      { userId: scope.userId, workspaceId: scope.workspaceId, workbench: scope.workbench },
      { code: 'INVALID_BOOK_INPUT', message: '请求参数不合法', status: 400 },
    )
  }

  private audit(scope: ServiceScope, action: string, bookId: string, version: number): void {
    this.guard.log('books.audit', {
      outcome: 'ok',
      action,
      userId: scope.userId,
      workspaceId: scope.workspaceId,
      workbench: scope.workbench,
      bookId,
      version,
    })
  }
}
