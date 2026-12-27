import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { CanvasAssistantService } from './canvas-assistant-http.service.js'
import type { AssistantRoute } from './canvas-assistant-http.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/canvases/:canvasId/assistant'

function routeOf(request: FastifyRequest): AssistantRoute {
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
export class CanvasAssistantController {
  constructor(@Inject(CanvasAssistantService) private readonly assistants: CanvasAssistantService) {}

  @Get(`${base}/grants`)
  listGrants(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.listGrants(routeOf(request), routeParam(request, 'canvasId')),
    )
  }

  @Post(`${base}/grants`)
  createGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.createGrant(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Post(`${base}/grants/:grantId/revoke`)
  revokeGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.revokeGrant(
        routeOf(request),
        routeParam(request, 'canvasId'),
        routeParam(request, 'grantId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/history`)
  history(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.history(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Post(`${base}/run`)
  run(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.run(routeOf(request), routeParam(request, 'canvasId'), request.body),
    )
  }

  @Post(`${base}/media/confirm`)
  confirmMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.media(routeOf(request), routeParam(request, 'canvasId'), request.body, 'confirm'),
    )
  }

  @Post(`${base}/media/reject`)
  rejectMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.media(routeOf(request), routeParam(request, 'canvasId'), request.body, 'reject'),
    )
  }

  @Post(`${base}/media/result`)
  resultMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.media(routeOf(request), routeParam(request, 'canvasId'), request.body, 'result'),
    )
  }

  @Post(`${base}/media/file`)
  fileMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.media(routeOf(request), routeParam(request, 'canvasId'), request.body, 'file'),
    )
  }

  @Post(`${base}/media/history`)
  historyMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.media(routeOf(request), routeParam(request, 'canvasId'), request.body, 'history'),
    )
  }

  @Get(`${base}/changes`)
  listChanges(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.listChanges(routeOf(request), routeParam(request, 'canvasId'), queryOf(request)),
    )
  }

  @Get(`${base}/changes/:changeId`)
  getChange(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.getChange(
        routeOf(request),
        routeParam(request, 'canvasId'),
        routeParam(request, 'changeId'),
      ),
    )
  }

  @Post(`${base}/changes/:changeId/confirm`)
  confirmChange(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.confirmChange(
        routeOf(request),
        routeParam(request, 'canvasId'),
        routeParam(request, 'changeId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/changes/:changeId/undo`)
  undoChange(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.undoChange(
        routeOf(request),
        routeParam(request, 'canvasId'),
        routeParam(request, 'changeId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/changes/:changeId/reject`)
  rejectChange(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.rejectChange(
        routeOf(request),
        routeParam(request, 'canvasId'),
        routeParam(request, 'changeId'),
        request.body,
      ),
    )
  }

  @Get(`${base}/audit`)
  listAudit(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'canvas_assistant.request_failed', () =>
      this.assistants.listAudit(routeOf(request), routeParam(request, 'canvasId'), queryOf(request)),
    )
  }
}
