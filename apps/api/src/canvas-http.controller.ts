import { CanvasNodeService } from './canvas-node.service.ts'
import { Controller, Delete, Get, Inject, Patch, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { CanvasService, type CanvasRoute } from './canvas-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases'

function routeOf(request: FastifyRequest): CanvasRoute {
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
export class CanvasController {
  constructor(
    @Inject(CanvasService) private readonly canvases: CanvasService,
    @Inject(CanvasNodeService) private readonly nodes: CanvasNodeService,
  ) {}

  @Post(base + '/:canvasId/node-orders')
  nodeOrders(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.nodes.nodeOrders(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Post(base + '/:canvasId/node-media')
  editNodeMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.nodes.editNodeMedia(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Get(base)
  listCanvases(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.listCanvases(routeOf(request), queryOf(request)),
    )
  }

  @Post(base)
  createCanvas(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.createCanvas(routeOf(request), request.body),
    )
  }

  @Post(`${base}/import`)
  importCanvasPackage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.importCanvasPackage(routeOf(request), request.body),
    )
  }

  @Post(`${base}/export`)
  exportCanvasPackage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.exportCanvasPackage(routeOf(request), request.body),
    )
  }

  @Post(`${base}/archive/import`)
  importCanvasArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.importCanvasArchive(routeOf(request), request.body),
    )
  }

  @Post(`${base}/clipboard/copy`)
  copyCanvasClipboard(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.copyCanvasClipboard(routeOf(request), request.body),
    )
  }

  @Post(`${base}/clipboard/paste`)
  pasteCanvasClipboard(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.pasteCanvasClipboard(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:canvasId/media/preview`)
  previewMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.previewMedia(
        routeOf(request),
        routeParam(request, 'canvasId'),
        queryOf(request),
        requestHeader(request, 'range'),
      ),
    )
  }

  @Get(`${base}/:canvasId/archive`)
  exportCanvasArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.exportCanvasArchive(routeOf(request), routeParam(request, 'canvasId')),
    )
  }

  @Get(`${base}/:canvasId`)
  openCanvas(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.openCanvas(routeOf(request), routeParam(request, 'canvasId')),
    )
  }

  @Post(`${base}/:canvasId/media/png`)
  savePng(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.savePng(routeOf(request), routeParam(request, 'canvasId'), {
        query: queryOf(request),
        mime: requestHeader(request, 'content-type'),
        body: request.body,
      }),
    )
  }

  @Post(`${base}/:canvasId/media/derive`)
  deriveCanvasMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.deriveCanvasMedia(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Post(`${base}/:canvasId/media/frame`)
  captureCanvasFrame(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.captureCanvasFrame(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Patch(`${base}/:canvasId`)
  renameCanvas(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.renameCanvas(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Put(`${base}/:canvasId/document`)
  saveCanvasDocument(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.saveCanvasDocument(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Post(`${base}/:canvasId/copy`)
  copyCanvas(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.copyCanvas(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Delete(`${base}/:canvasId`)
  deleteCanvas(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvases.request_failed', () =>
      this.canvases.deleteCanvas(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }
}
