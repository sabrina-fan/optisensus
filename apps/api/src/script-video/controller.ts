import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import type { ScriptVideoRoute } from './http-support.ts'
import { ScriptVideoHttpService } from './http.service.ts'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-videos'

function routeOf(request: FastifyRequest): ScriptVideoRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryText(request: FastifyRequest, key: string): string | undefined {
  const query = request.query
  if (typeof query !== 'object' || query === null) return undefined
  const value = (query as Record<string, unknown>)[key]
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

@Controller()
export class ScriptVideoController {
  constructor(@Inject(ScriptVideoHttpService) private readonly videos: ScriptVideoHttpService) {}

  @Get(`${base}/examples`)
  examples(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.examples(routeOf(request)),
    )
  }

  @Get(`${base}/examples/:exampleId`)
  example(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.example(routeOf(request), routeParam(request, 'exampleId')),
    )
  }

  @Get(`${base}/model-profiles`)
  modelProfiles(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.modelProfiles(routeOf(request), queryText(request, 'purpose')),
    )
  }

  @Post(`${base}/preview`)
  preview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.preview(routeOf(request), request.body),
    )
  }

  @Get(base)
  list(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.listCopies(routeOf(request)),
    )
  }

  @Post(base)
  create(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.createCopy(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:copyId`)
  getCopy(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.getCopy(routeOf(request), routeParam(request, 'copyId')),
    )
  }

  @Patch(`${base}/:copyId`)
  update(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.updateCopy(routeOf(request), routeParam(request, 'copyId'), request.body),
    )
  }

  @Post(`${base}/:copyId/tasks/stop`)
  stopTasks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.stopTasks(routeOf(request), routeParam(request, 'copyId'), request.body),
    )
  }

  @Post(`${base}/:copyId/tasks/retry`)
  retryTasks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.retryTasks(routeOf(request), routeParam(request, 'copyId'), request.body),
    )
  }

  @Get(`${base}/:copyId/renders`)
  listRenders(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.listRenders(routeOf(request), routeParam(request, 'copyId')),
    )
  }

  @Post(`${base}/:copyId/renders`)
  createRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.createRender(routeOf(request), routeParam(request, 'copyId'), request.body),
    )
  }

  @Get(`${base}/:copyId/renders/:renderId`)
  getRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.getRender(routeOf(request), routeParam(request, 'copyId'), routeParam(request, 'renderId')),
    )
  }

  @Post(`${base}/:copyId/renders/:renderId/retry`)
  retryRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.retryRender(
        routeOf(request),
        routeParam(request, 'copyId'),
        routeParam(request, 'renderId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:copyId/renders/:renderId/archive`)
  createArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.createArchive(
        routeOf(request),
        routeParam(request, 'copyId'),
        routeParam(request, 'renderId'),
        request.body,
      ),
    )
  }

  @Get(`${base}/:copyId/renders/:renderId/archive`)
  getArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.getArchive(
        routeOf(request),
        routeParam(request, 'copyId'),
        routeParam(request, 'renderId'),
      ),
    )
  }

  @Post(`${base}/:copyId/renders/:renderId/archive/retry`)
  retryArchive(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.retryArchive(
        routeOf(request),
        routeParam(request, 'copyId'),
        routeParam(request, 'renderId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:copyId/renders/:renderId/archive/download-grants`)
  downloadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_video.request_failed', () =>
      this.videos.downloadGrant(
        routeOf(request),
        routeParam(request, 'copyId'),
        routeParam(request, 'renderId'),
        request.body,
      ),
    )
  }
}
