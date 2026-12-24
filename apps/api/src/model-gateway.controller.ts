import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam, sendHttpFailure } from './http-result.js'
import { serveModelInvocationStream } from './model-gateway-stream.js'
import {
  ModelGatewayService,
  type ModelGatewayProjectRoute,
  type ModelGatewayRoute,
} from './model-gateway.service.js'
import { noteTrace, withRequestTrace } from './observability-context.js'

const workspaceBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench'
const base = `${workspaceBase}/models`
const projectBase = `${workspaceBase}/projects/:projectId/models`

function routeOf(request: FastifyRequest): ModelGatewayRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function projectRouteOf(request: FastifyRequest): ModelGatewayProjectRoute {
  return { ...routeOf(request), projectId: routeParam(request, 'projectId') }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

@Controller()
export class ModelGatewayController {
  constructor(@Inject(ModelGatewayService) private readonly models: ModelGatewayService) {}

  @Get(`${base}/capabilities`)
  capabilities(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.capabilities(routeOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/invocations/stream`)
  async streamInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    await withRequestTrace(request, async () => {
      const controller = new AbortController()
      const stop = (): void => controller.abort()
      request.raw.on('close', stop)
      reply.raw.on('close', stop)
      try {
        const stream = await this.models.prepareInvocationStream(
          routeOf(request),
          request.body,
          controller.signal,
        )
        await serveModelInvocationStream(stream, request, reply)
      } catch (error) {
        sendHttpFailure(reply, 'models.stream_failed', error)
        noteTrace({ httpStatus: reply.statusCode >= 400 ? reply.statusCode : 500 })
      } finally {
        request.raw.off('close', stop)
        reply.raw.off('close', stop)
      }
    })
  }

  @Post(`${base}/invocations`)
  submitInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.submitInvocation(routeOf(request), request.body),
    )
  }

  @Post(`${projectBase}/ocr`)
  ocrProjectSample(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.ocr_failed', () =>
      this.models.ocrProjectSample(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/depth`)
  depthProjectSample(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.depth_failed', () =>
      this.models.depthProjectSample(projectRouteOf(request), request.body),
    )
  }

  @Get(`${base}/invocations/:invocationId`)
  getInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.getInvocation(routeOf(request), routeParam(request, 'invocationId')),
    )
  }

  @Post(`${base}/invocations/:invocationId/cancel`)
  cancelInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.cancelInvocation(routeOf(request), routeParam(request, 'invocationId'), request.body),
    )
  }
}
