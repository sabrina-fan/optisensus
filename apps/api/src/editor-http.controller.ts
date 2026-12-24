import { Controller, Get, Inject, Param, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { EditorRoute } from './editor-http-support.js'
import { EditorService } from './editor-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor'

function routeOf(request: FastifyRequest): EditorRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class EditorController {
  constructor(@Inject(EditorService) private readonly editor: EditorService) {}

  @Get(base)
  getEditor(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () => this.editor.getEditor(routeOf(request)))
  }

  @Post(`${base}/init`)
  initEditor(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.editor.initEditor(routeOf(request), request.body),
    )
  }

  @Post(`${base}/revisions`)
  saveRevision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'editor.request_failed', () =>
      this.editor.saveRevision(routeOf(request), request.body),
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
}
