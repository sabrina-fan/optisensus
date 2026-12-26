import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam, sendHttpFailure } from './http-result.js'
import { DepthService, type DepthRoute } from './depth.service.js'
import { serveDepthVideoStream } from './depth-video-stream.js'
import { noteTrace, withRequestTrace } from './observability-context.js'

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
  async video(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    await withRequestTrace(request, async () => {
      const controller = new AbortController()
      const stop = (): void => {
        if (!reply.raw.writableEnded) controller.abort()
      }
      reply.raw.on('close', stop)
      try {
        let stream
        try {
          stream = await this.depths.prepareVideoStream(
            routeOf(request),
            routeParam(request, 'jobId'),
            controller.signal,
          )
        } catch (error) {
          if (!controller.signal.aborted) {
            const status = (error as { status?: unknown }).status
            noteTrace({
              httpStatus: typeof status === 'number' ? status : 500,
              ...(typeof (error as { code?: unknown }).code === 'string'
                ? { errorCode: (error as { code: string }).code }
                : {}),
            })
            sendHttpFailure(reply, 'depth.request_failed', error)
          }
          return
        }
        noteTrace({ httpStatus: 200 })
        await serveDepthVideoStream(stream, request, reply, controller.signal)
      } finally {
        reply.raw.off('close', stop)
      }
    })
  }
}
