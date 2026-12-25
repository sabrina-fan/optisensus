import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { SoundRoute } from './sound-http-support.js'
import { SoundHttpService } from './sound-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/editor/sound'

function routeOf(request: FastifyRequest): SoundRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryString(request: FastifyRequest, key: string): string {
  const query = request.query
  if (typeof query !== 'object' || query === null) return ''
  const value = (query as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : ''
}

@Controller()
export class SoundController {
  constructor(@Inject(SoundHttpService) private readonly sound: SoundHttpService) {}

  @Get(base)
  state(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () => this.sound.getSound(routeOf(request)))
  }

  @Get(`${base}/revisions/:revision`)
  revision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () =>
      this.sound.getRevision(routeOf(request), routeParam(request, 'revision')),
    )
  }

  @Post(`${base}/revisions`)
  save(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () =>
      this.sound.saveRevision(routeOf(request), request.body),
    )
  }

  @Post(`${base}/revisions/:revision/exports`)
  exportRevision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () =>
      this.sound.exportRevision(routeOf(request), routeParam(request, 'revision'), request.body),
    )
  }

  @Get(`${base}/exports/:exportId`)
  getExport(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () =>
      this.sound.getExport(routeOf(request), routeParam(request, 'exportId')),
    )
  }

  @Post(`${base}/exports/:exportId/verify`)
  verifyExport(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () =>
      this.sound.verifyExport(routeOf(request), routeParam(request, 'exportId')),
    )
  }

  @Get(`${base}/compare`)
  compare(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'sound.request_failed', () =>
      this.sound.compareExports(
        routeOf(request),
        queryString(request, 'left'),
        queryString(request, 'right'),
      ),
    )
  }
}
