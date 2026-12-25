import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { PopostHttpService } from './http.service.ts'
import type { PopostRoute } from './http-support.ts'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/popost'

function routeOf(request: FastifyRequest): PopostRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class PopostController {
  constructor(@Inject(PopostHttpService) private readonly popost: PopostHttpService) {}

  @Get(`${base}/engines`)
  engines(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () => this.popost.engines(routeOf(request)))
  }

  @Get(`${base}/projects`)
  listProjects(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () => this.popost.listProjects(routeOf(request)))
  }

  @Post(`${base}/projects`)
  createProject(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.createProject(routeOf(request), request.body),
    )
  }

  @Get(`${base}/projects/:popostId`)
  getProject(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.getProject(routeOf(request), routeParam(request, 'popostId')),
    )
  }

  @Patch(`${base}/projects/:popostId`)
  updateProject(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.updateProject(routeOf(request), routeParam(request, 'popostId'), request.body),
    )
  }

  @Post(`${base}/projects/:popostId/previews`)
  createPreview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.createPreview(routeOf(request), routeParam(request, 'popostId'), request.body),
    )
  }

  @Post(`${base}/projects/:popostId/renders`)
  createRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.createRender(routeOf(request), routeParam(request, 'popostId'), request.body),
    )
  }

  @Get(`${base}/projects/:popostId/renders`)
  listRenders(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.listRenders(routeOf(request), routeParam(request, 'popostId')),
    )
  }

  @Get(`${base}/projects/:popostId/renders/:renderId`)
  getRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.getRender(
        routeOf(request),
        routeParam(request, 'popostId'),
        routeParam(request, 'renderId'),
      ),
    )
  }

  @Post(`${base}/projects/:popostId/renders/:renderId/retry`)
  retryRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.retryRender(
        routeOf(request),
        routeParam(request, 'popostId'),
        routeParam(request, 'renderId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/projects/:popostId/renders/:renderId/download-grants`)
  downloadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'popost.request_failed', () =>
      this.popost.downloadGrant(
        routeOf(request),
        routeParam(request, 'popostId'),
        routeParam(request, 'renderId'),
        request.body,
      ),
    )
  }
}
