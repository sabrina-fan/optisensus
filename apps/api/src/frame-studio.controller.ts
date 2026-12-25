import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { FrameJobRoute } from './frame-job-route.js'
import { FrameStudioService } from './frame-studio.service.js'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/frame-jobs'

function routeOf(request: FastifyRequest): FrameJobRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class FrameStudioController {
  constructor(@Inject(FrameStudioService) private readonly studio: FrameStudioService) {}

  @Post(`${base}/source-readiness`)
  sourceReadiness(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_studio.request_failed', () =>
      this.studio.sourceReadiness(routeOf(request), request.body),
    )
  }

  @Get(`${base}/sources/:versionId/video`)
  readSourceVideo(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_studio.request_failed', () =>
      this.studio.readSourceVideo(
        routeOf(request),
        routeParam(request, 'versionId'),
        requestHeader(request, 'range'),
      ),
    )
  }

  @Post(`${base}/:jobId/preview-links`)
  issuePreviewLink(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_studio.request_failed', () =>
      this.studio.issuePreviewLink(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/preview-links/refresh`)
  refreshPreviewLink(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_studio.request_failed', () =>
      this.studio.refreshPreviewLink(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Post(`${base}/:jobId/preview-revoke`)
  revokePreviewLink(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_studio.request_failed', () =>
      this.studio.revokePreviewLink(routeOf(request), routeParam(request, 'jobId')),
    )
  }

  @Get(`${base}/:jobId/preview/:token`)
  readPreview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'frame_studio.request_failed', () =>
      this.studio.readPreview(
        routeOf(request),
        routeParam(request, 'jobId'),
        routeParam(request, 'token'),
        requestHeader(request, 'range'),
      ),
    )
  }
}
