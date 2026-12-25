import { Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { DeliveryRoute } from './editor-delivery/service-support.js'
import { EditorExportService } from './editor-export.service.js'
import { EditorHandoffService } from './editor-handoff.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor'

function routeOf(request: FastifyRequest): DeliveryRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class EditorDeliveryController {
  constructor(
    @Inject(EditorHandoffService) private readonly handoffs: EditorHandoffService,
    @Inject(EditorExportService) private readonly exports: EditorExportService,
  ) {}

  @Post(`${base}/handoffs`)
  createHandoff(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.handoffs.createHandoff(routeOf(request), request.body),
    )
  }

  @Get(`${base}/handoffs`)
  listHandoffs(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.handoffs.listHandoffs(routeOf(request)),
    )
  }

  @Post(`${base}/exports`)
  createExport(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.exports.createExport(routeOf(request), request.body),
    )
  }

  @Get(`${base}/exports`)
  listExports(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.exports.listExports(routeOf(request)),
    )
  }

  @Get(`${base}/exports/:exportId`)
  getExport(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Param('exportId') exportId: string,
  ): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.exports.getExport(routeOf(request), exportId),
    )
  }

  @Post(`${base}/exports/:exportId/items/:itemId/retry`)
  retryExportItem(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Param('exportId') exportId: string,
    @Param('itemId') itemId: string,
  ): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.exports.retryItem(routeOf(request), exportId, itemId, request.body),
    )
  }

  @Get(`${base}/exports/:exportId/items/:itemId/download`)
  downloadExportItem(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Param('exportId') exportId: string,
    @Param('itemId') itemId: string,
  ): Promise<void> {
    return executeHttpResult(reply, 'editor_delivery.request_failed', () =>
      this.exports.downloadItem(routeOf(request), exportId, itemId),
    )
  }
}
