import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { ImageWorkflowService, type ImageWorkflowRoute } from './image-workflow.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/image-workflows'

function routeOf(request: FastifyRequest): ImageWorkflowRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class ImageWorkflowController {
  constructor(@Inject(ImageWorkflowService) private readonly workflows: ImageWorkflowService) {}

  @Get(`${base}/bindings`)
  listBindings(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.listBindings(routeOf(request)),
    )
  }

  @Post(`${base}/bindings`)
  bindConfigNode(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.bindConfigNode(routeOf(request), request.body),
    )
  }

  @Post(`${base}/drafts`)
  draft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.draft(routeOf(request), request.body),
    )
  }

  @Get(`${base}/runs`)
  listRuns(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.listRuns(routeOf(request)),
    )
  }

  @Post(`${base}/runs/preview`)
  previewRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.createRun(routeOf(request), request.body, true),
    )
  }

  @Post(`${base}/runs`)
  createRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.createRun(routeOf(request), request.body),
    )
  }

  @Get(`${base}/runs/:runId`)
  getRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.getRun(routeOf(request), routeParam(request, 'runId')),
    )
  }

  @Post(`${base}/runs/:runId/refresh`)
  refreshRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.refreshRun(routeOf(request), routeParam(request, 'runId')),
    )
  }

  @Post(`${base}/runs/:runId/items/:itemId/check`)
  checkItem(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.checkItem(routeOf(request), routeParam(request, 'runId'), routeParam(request, 'itemId')),
    )
  }

  @Post(`${base}/runs/:runId/items/:itemId/retry`)
  retryItem(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.retryItem(
        routeOf(request),
        routeParam(request, 'runId'),
        routeParam(request, 'itemId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/runs/:runId/items/:itemId/cancel`)
  cancelItem(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'image_workflows.request_failed', () =>
      this.workflows.cancelItem(
        routeOf(request),
        routeParam(request, 'runId'),
        routeParam(request, 'itemId'),
        request.body,
      ),
    )
  }
}
