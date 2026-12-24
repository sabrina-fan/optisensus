import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { ExecutorService, type ExecutorRoute } from './executor.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/executor'

function routeOf(request: FastifyRequest): ExecutorRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class ExecutorController {
  constructor(@Inject(ExecutorService) private readonly executor: ExecutorService) {}

  @Post(`${base}/jobs`)
  createJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'executor.request_failed', () =>
      this.executor.createJob(routeOf(request), request.body),
    )
  }

  @Get(`${base}/queues`)
  listQueues(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'executor.request_failed', () =>
      this.executor.listQueues(routeOf(request)),
    )
  }

  @Get(`${base}/jobs/:jobId`)
  getJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'executor.request_failed', () =>
      this.executor.getJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/jobs/:jobId/start`)
  startJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'executor.request_failed', () =>
      this.executor.startJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/jobs/:jobId/complete`)
  completeJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'executor.request_failed', () =>
      this.executor.completeJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/jobs/:jobId/cancel`)
  cancelJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'executor.request_failed', () =>
      this.executor.cancelJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }
}
