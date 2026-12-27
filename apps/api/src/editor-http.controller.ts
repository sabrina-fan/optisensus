import { Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { EditorRoute } from './editor-http-support.js'
import { EditorService } from './editor-http.service.js'
import { EditorPauseTrimService } from './editor-pause-trim.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor'

function routeOf(request: FastifyRequest): EditorRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function writeRoute(request: FastifyRequest, reply: FastifyReply): EditorRoute {
  const controller = new AbortController()
  reply.raw.once('close', () => {
    if (!reply.raw.writableFinished) controller.abort()
  })
  return { ...routeOf(request), signal: controller.signal }
}

@Controller()
export class EditorController {
  constructor(
    @Inject(EditorService) private readonly editor: EditorService,
    @Inject(EditorPauseTrimService) private readonly pauseTrim: EditorPauseTrimService,
  ) {}

  @Get(base)
  getEditor(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () => this.editor.getEditor(routeOf(request)))
  }

  @Post(`${base}/init`)
  initEditor(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.editor.initEditor(writeRoute(request, reply), request.body),
    )
  }

  @Post(`${base}/revisions`)
  saveRevision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.editor.saveRevision(writeRoute(request, reply), request.body),
    )
  }

  @Get(`${base}/revisions/:revision`)
  getRevision(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Param('revision') revision: string,
  ): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.editor.getRevision(routeOf(request), revision),
    )
  }

  @Post(`${base}/pause-trim/analyses`)
  createPauseTrimAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.pauseTrim.createAnalysis(routeOf(request), request.body),
    )
  }

  @Get(`${base}/pause-trim/analyses/:analysisId`)
  getPauseTrimAnalysis(
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
    @Param('analysisId') analysisId: string,
  ): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.pauseTrim.getAnalysis(routeOf(request), analysisId),
    )
  }
}
