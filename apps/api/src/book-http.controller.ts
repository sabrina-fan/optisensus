import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { BookService, type BookRoute } from './book-http.service.js'
import { BookStudioService } from './book-studio.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/books'

function routeOf(request: FastifyRequest): BookRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

@Controller()
export class BookController {
  constructor(
    @Inject(BookService) private readonly books: BookService,
    @Inject(BookStudioService) private readonly studio: BookStudioService,
  ) {}

  @Get(base)
  listBooks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.listBooks(routeOf(request), queryOf(request)),
    )
  }

  @Post(base)
  importBook(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.importBook(routeOf(request), request.body, requestHeader(request, 'x-filename')),
    )
  }

  @Get(`${base}/:bookId`)
  openBook(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.openBook(routeOf(request), routeParam(request, 'bookId')),
    )
  }

  @Patch(`${base}/:bookId`)
  configureBook(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.configureBook(routeOf(request), routeParam(request, 'bookId'), request.body),
    )
  }

  @Post(`${base}/:bookId/settings`)
  updateBookSettings(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.configureBook(routeOf(request), routeParam(request, 'bookId'), request.body),
    )
  }

  @Post(`${base}/:bookId/references`)
  registerReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.registerReference(routeOf(request), routeParam(request, 'bookId'), request.body),
    )
  }

  @Post(`${base}/:bookId/ideas`)
  generateIdeas(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.generateIdeas(routeOf(request), routeParam(request, 'bookId'), request.body),
    )
  }

  @Post(base + '/:bookId/ideas/:ideaId/select')
  selectIdea(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.selectIdea(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'ideaId'),
        request.body,
      ),
    )
  }

  @Patch(`${base}/:bookId/drafts/:draftId`)
  updateDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.updateDraft(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/audio`)
  uploadAudio(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.uploadAudio(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        {
          query: queryOf(request),
          body: request.body,
          contentTypeHeader: requestHeader(request, 'content-type'),
          fileNameHeader: requestHeader(request, 'x-filename'),
        },
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/lock`)
  lockDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.lockDraft(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/layouts`)
  generateLayouts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.generateLayouts(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/approve`)
  approveDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.approveDraft(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/final`)
  finalizeDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.finalizeDraft(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/one-click`)
  oneClickDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.oneClickDraft(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Get(`${base}/:bookId/creation`)
  creationCatalog(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationCatalog(routeOf(request), routeParam(request, 'bookId')),
    )
  }

  @Post(`${base}/:bookId/creation/sound-catalog/refresh`)
  creationSoundCatalogRefresh(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationSoundCatalogRefresh(routeOf(request), routeParam(request, 'bookId')),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/creation/plan`)
  creationPlan(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationPlan(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/drafts/:draftId/creation`)
  creationCreate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationCreate(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'draftId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/creation/runs/:runId/stop`)
  creationStop(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationStop(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'runId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/creation/runs/:runId/remove`)
  creationRemove(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationRemove(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'runId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/creation/runs/:runId/confirm`)
  creationConfirm(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationConfirm(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'runId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:bookId/creation/batch/pair`)
  creationBatchPair(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatchPair(routeOf(request), routeParam(request, 'bookId'), request.body),
    )
  }

  @Get(`${base}/:bookId/creation/batch/status`)
  creationBatchStatus(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatchStatus(routeOf(request), routeParam(request, 'bookId')),
    )
  }

  @Post(`${base}/:bookId/creation/batch`)
  creationBatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatch(routeOf(request), routeParam(request, 'bookId'), request.body),
    )
  }

  @Get(`${base}/:bookId/creation/batches`)
  creationBatchList(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatchList(routeOf(request), routeParam(request, 'bookId')),
    )
  }

  @Post(`${base}/:bookId/creation/batches/:batchId/cancel-pending`)
  creationBatchCancel(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatchCancel(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'batchId'),
        request.body,
      ),
    )
  }

  @Get(`${base}/:bookId/creation/batches/:batchId`)
  creationBatchGet(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatchGet(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'batchId'),
      ),
    )
  }

  @Post(`${base}/:bookId/creation/batches/:batchId/retry`)
  creationBatchRetry(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.studio.creationBatchRetry(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'batchId'),
        request.body,
      ),
    )
  }

  @Get(`${base}/:bookId/pages/:page/image`)
  getPageImage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.getPageImage(
        routeOf(request),
        routeParam(request, 'bookId'),
        routeParam(request, 'page'),
        queryOf(request),
      ),
    )
  }

  @Get(`${base}/:bookId/cover`)
  getCoverImage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'books.request_failed', () =>
      this.books.getCoverImage(routeOf(request), routeParam(request, 'bookId'), queryOf(request)),
    )
  }
}
