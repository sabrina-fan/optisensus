import { Controller, Get, Inject, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { ObservabilityService, type ObservabilityRoute } from './observability.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/observability'

function routeOf(request: FastifyRequest): ObservabilityRoute {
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
export class ObservabilityController {
  constructor(@Inject(ObservabilityService) private readonly observability: ObservabilityService) {}

  @Get(`${base}/traces/:traceId`)
  getTrace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'observability.request_failed', () =>
      this.observability.getTrace(routeOf(request), routeParam(request, 'traceId'), queryOf(request)),
    )
  }

  @Get(`${base}/records`)
  listRecords(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'observability.request_failed', () =>
      this.observability.listRecords(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/audit`)
  listAudit(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'observability.request_failed', () =>
      this.observability.listAudit(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/audit/export`)
  exportAudit(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'observability.request_failed', () =>
      this.observability.exportAudit(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/metrics`)
  metrics(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'observability.request_failed', () =>
      this.observability.metrics(routeOf(request), queryOf(request)),
    )
  }
}
