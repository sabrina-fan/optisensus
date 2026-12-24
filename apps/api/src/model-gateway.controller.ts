import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { ModelGatewayService, type ModelGatewayRoute } from './model-gateway.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models'

function routeOf(request: FastifyRequest): ModelGatewayRoute {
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
export class ModelGatewayController {
  constructor(@Inject(ModelGatewayService) private readonly models: ModelGatewayService) {}

  @Get(`${base}/capabilities`)
  capabilities(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.capabilities(routeOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/invocations`)
  submitInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.submitInvocation(routeOf(request), request.body),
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
