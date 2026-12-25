import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { serveFrameJobStream } from './frame-job-stream.js'
import type { FrameJobRoute } from './frame-job-route.js'
import { FrameJobService } from './frame-job.service.js'
import { executeHttpResult, requestHeader, routeParam, sendHttpFailure } from './http-result.js'
import { noteTrace, withRequestTrace } from './observability-context.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs'

function routeOf(request: FastifyRequest): FrameJobRoute {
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
export class FrameJobController {
  constructor(@Inject(FrameJobService) private readonly jobs: FrameJobService) {}

  @Post(base)
  createFrameJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.createFrameJob(routeOf(request), request.body),
    )
  }

  @Get(base)
  listFrameJobs(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.listFrameJobs(routeOf(request)),
    )
  }

  @Get(`${base}/:jobId`)
  getFrameJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.getFrameJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/reconcile`)
  reconcileFrameJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.reconcileFrameJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/authorization`)
  renewFrameJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.renewFrameJob(routeOf(request), routeParam(request, 'jobId'), request.body),
    )
  }

  @Post(`${base}/:jobId/cancel`)
  cancelFrameJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.cancelFrameJob(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/retry`)
  retryFrameJob(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.retryFrameJob(routeOf(request), routeParam(request, 'jobId'), request.body),
    )
  }

  @Get(`${base}/:jobId/events`)
  listFrameJobEvents(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_jobs.request_failed', () =>
      this.jobs.listFrameJobEvents(
        routeOf(request),
        routeParam(request, 'jobId'),
        queryOf(request),
        requestHeader(request, 'last-event-id'),
      ),
    )
  }

  @Get(`${base}/:jobId/events/stream`)
  async streamFrameJobEvents(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    await withRequestTrace(request, async () => {
      try {
        const plan = await this.jobs.prepareStream(
          routeOf(request),
          routeParam(request, 'jobId'),
          queryOf(request),
          requestHeader(request, 'last-event-id'),
        )
        await serveFrameJobStream(plan, request, reply)
      } catch (error) {
        sendHttpFailure(reply, 'frame_jobs.stream_failed', error)
        noteTrace({ httpStatus: reply.statusCode >= 400 ? reply.statusCode : 500 })
      }
    })
  }
}
