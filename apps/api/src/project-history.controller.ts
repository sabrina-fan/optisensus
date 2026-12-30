import { HistoryTasksService } from './project-history-tasks.service.js'
import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { ProjectHistoryRoute } from './project-history-context.service.js'
import { ProjectHistoryHttpService } from './project-history-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/history'

function routeOf(request: FastifyRequest): ProjectHistoryRoute {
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

@Controller()
export class ProjectHistoryController {
  @Get(`${base}/tasks`)
  recent(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'project_history.request_failed', () => this.tasks.list(routeOf(request)))
  }
  @Post(`${base}/tasks/:kind/:id/:action`)
  changeTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.tasks.change(
        routeOf(request),
        routeParam(request, 'kind'),
        routeParam(request, 'id'),
        routeParam(request, 'action'),
        request.body,
      ),
    )
  }
  constructor(
    @Inject(HistoryTasksService) private readonly tasks: HistoryTasksService,
    @Inject(ProjectHistoryHttpService) private readonly history: ProjectHistoryHttpService,
  ) {}

  @Get(base)
  list(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.list(routeOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/maintenance/purge`)
  purge(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.purge(routeOf(request), request.body),
    )
  }

  @Get(`${base}/access/:grantId`)
  access(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.access(routeOf(request), routeParam(request, 'grantId')),
    )
  }

  @Get(`${base}/:historyId/fulltext/:version`)
  fullText(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    reply.header('Cache-Control', 'private, no-store')
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.text(
        routeOf(request),
        routeParam(request, 'historyId'),
        routeParam(request, 'version'),
        queryOf(request).part,
      ),
    )
  }
  @Get(`${base}/:historyId`)
  detail(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.detail(routeOf(request), routeParam(request, 'historyId')),
    )
  }

  @Post(`${base}/:historyId/access`)
  createAccess(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.createAccess(routeOf(request), routeParam(request, 'historyId'), request.body),
    )
  }

  @Post(`${base}/:historyId/recycle`)
  recycle(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.recycle(routeOf(request), routeParam(request, 'historyId'), request.body),
    )
  }

  @Post(`${base}/:historyId/restore`)
  restore(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.restore(routeOf(request), routeParam(request, 'historyId'), request.body),
    )
  }

  @Post(`${base}/:historyId/references`)
  createReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.createReference(routeOf(request), routeParam(request, 'historyId'), request.body),
    )
  }

  @Post(`${base}/:historyId/references/:referenceId/release`)
  releaseReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'project_history.request_failed', () =>
      this.history.releaseReference(
        routeOf(request),
        routeParam(request, 'historyId'),
        routeParam(request, 'referenceId'),
        request.body,
      ),
    )
  }
}
