import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { DepthService, type DepthRoute } from './depth.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/depth-jobs'

function routeOf(request: FastifyRequest): DepthRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class DepthController {
  constructor(@Inject(DepthService) private readonly depths: DepthService) {}

  @Post(base)
  submit(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'depth.request_failed', () =>
      this.depths.submit(routeOf(request), request.body),
    )
  }

  @Get(base)
  list(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'depth.request_failed', () => this.depths.listJobs(routeOf(request)))
  }

  @Get(`${base}/:jobId`)
  get(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'depth.request_failed', () =>
      this.depths.getJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/reconcile`)
  reconcile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'depth.request_failed', () =>
      this.depths.reconcileJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/cancel`)
  cancel(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'depth.request_failed', () =>
      this.depths.cancelJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Get(`${base}/:jobId/video`)
  video(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'depth.request_failed', () =>
      this.depths.downloadVideo(routeOf(request), routeParam(request, 'jobId')),
    )
  }
}
