import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { DeliveryService, type DeliveryRoute } from './delivery.service.js'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/deliveries'

function routeOf(request: FastifyRequest): DeliveryRoute {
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
export class DeliveryController {
  constructor(@Inject(DeliveryService) private readonly deliveries: DeliveryService) {}

  @Post(base)
  createArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.createArchive(routeOf(request), request.body),
    )
  }

  @Get(base)
  listArchives(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.listArchives(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/cover`)
  projectCover(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.projectCover(routeOf(request)),
    )
  }

  @Get(`${base}/:archiveId`)
  getArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.getArchive(routeOf(request), routeParam(request, 'archiveId')),
    )
  }

  @Get(`${base}/:archiveId/manifest`)
  getManifest(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.getManifest(routeOf(request), routeParam(request, 'archiveId')),
    )
  }

  @Post(`${base}/:archiveId/retry`)
  retryArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.retryArchive(routeOf(request), routeParam(request, 'archiveId'), request.body),
    )
  }

  @Post(`${base}/:archiveId/items/:itemId/download-grants`)
  issueDownloadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.issueDownloadGrant(
        routeOf(request),
        routeParam(request, 'archiveId'),
        routeParam(request, 'itemId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:archiveId/items/:itemId/download-grants/:grantId/renew`)
  renewDownloadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'delivery.request_failed', () =>
      this.deliveries.renewDownloadGrant(
        routeOf(request),
        routeParam(request, 'archiveId'),
        routeParam(request, 'itemId'),
        routeParam(request, 'grantId'),
        request.body,
      ),
    )
  }
}
