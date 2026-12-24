import { Controller, Delete, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { UploadHeaderBag } from './library-http-support.js'
import { LibraryService } from './library-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/library'

function routeOf(request: FastifyRequest) {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

function uploadHeadersOf(request: FastifyRequest): UploadHeaderBag {
  return {
    path: requestHeader(request, 'x-library-path'),
    category: requestHeader(request, 'x-library-category'),
    purpose: requestHeader(request, 'x-library-purpose'),
    bookId: requestHeader(request, 'x-library-book-id'),
    expectedSha256: requestHeader(request, 'x-library-expected-sha256'),
    hidden: requestHeader(request, 'x-library-hidden'),
  }
}

@Controller()
export class LibraryController {
  constructor(@Inject(LibraryService) private readonly library: LibraryService) {}

  @Get(`${base}/items`)
  listItems(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.listItems(routeOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/items`)
  uploadItem(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.uploadItem(routeOf(request), request.body, uploadHeadersOf(request)),
    )
  }

  @Delete(`${base}/items/:itemId`)
  deleteItem(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.deleteItem(routeOf(request), routeParam(request, 'itemId')),
    )
  }

  @Post(`${base}/selection/compare`)
  compareSelection(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.compareSelection(routeOf(request), request.body),
    )
  }

  @Post(`${base}/selection/prepare`)
  prepareSelection(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.prepareSelection(routeOf(request), request.body),
    )
  }

  @Post(`${base}/selection/jobs/:jobId/commit`)
  commitJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.commitJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/selection/jobs/:jobId/cancel`)
  cancelJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'library.request_failed', () =>
      this.library.cancelJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }
}
