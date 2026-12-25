import { Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { ManuscriptRoute } from './manuscript-http-support.js'
import { ManuscriptService } from './manuscript-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/manuscripts'

function routeOf(request: FastifyRequest): ManuscriptRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class ManuscriptController {
  constructor(@Inject(ManuscriptService) private readonly manuscript: ManuscriptService) {}

  @Get(base)
  getManuscript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'manuscript.request_failed', () =>
      this.manuscript.getManuscript(routeOf(request)),
    )
  }

  @Get(`${base}/revisions/:revision`)
  getRevision(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Param('revision') revision: string,
  ): Promise<void> {
    return executeHttpResult(reply, 'manuscript.request_failed', () =>
      this.manuscript.getRevision(routeOf(request), revision),
    )
  }

  @Post(`${base}/analyze`)
  analyze(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'manuscript.request_failed', () =>
      this.manuscript.analyze(routeOf(request), request.body),
    )
  }

  @Post(`${base}/init`)
  initManuscript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'manuscript.request_failed', () =>
      this.manuscript.initManuscript(routeOf(request), request.body),
    )
  }

  @Post(`${base}/revisions`)
  saveRevision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'manuscript.request_failed', () =>
      this.manuscript.saveRevision(routeOf(request), request.body),
    )
  }
}
