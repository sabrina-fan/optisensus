import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { modelRouteOf, queryOf } from './model-http.js'
import { ModelGatewayService } from './model-gateway.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models'

@Controller()
export class ModelGatewayController {
  constructor(@Inject(ModelGatewayService) private readonly models: ModelGatewayService) {}

  @Get(`${base}/capabilities`)
  capabilities(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.capabilities(modelRouteOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/invocations`)
  submitInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.submitInvocation(modelRouteOf(request), request.body),
    )
  }

  @Get(`${base}/invocations/:invocationId`)
  getInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.getInvocation(modelRouteOf(request), routeParam(request, 'invocationId')),
    )
  }

  @Post(`${base}/invocations/:invocationId/cancel`)
  cancelInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.request_failed', () =>
      this.models.cancelInvocation(modelRouteOf(request), routeParam(request, 'invocationId'), request.body),
    )
  }
}
