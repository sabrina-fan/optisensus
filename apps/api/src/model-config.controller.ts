import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { modelRouteOf, queryOf } from './model-http.js'
import { ModelConfigService } from './model-config.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin'

@Controller()
export class ModelConfigController {
  constructor(@Inject(ModelConfigService) private readonly config: ModelConfigService) {}

  @Get(`${base}/profiles`)
  listProfiles(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listProfiles(modelRouteOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/profiles`)
  createProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.createProfile(modelRouteOf(request), request.body),
    )
  }

  @Get(`${base}/profiles/:profileKey`)
  getProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.getProfile(modelRouteOf(request), routeParam(request, 'profileKey')),
    )
  }

  @Put(`${base}/profiles/:profileKey`)
  updateDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.updateDraft(modelRouteOf(request), routeParam(request, 'profileKey'), request.body),
    )
  }

  @Post(`${base}/profiles/:profileKey/publish`)
  publishProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.publishProfile(modelRouteOf(request), routeParam(request, 'profileKey'), request.body),
    )
  }

  @Post(`${base}/profiles/:profileKey/rollback`)
  rollbackProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.rollbackProfile(modelRouteOf(request), routeParam(request, 'profileKey'), request.body),
    )
  }

  @Post(`${base}/profiles/:profileKey/enable`)
  enableProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setEnabled(modelRouteOf(request), routeParam(request, 'profileKey'), true, request.body),
    )
  }

  @Post(`${base}/profiles/:profileKey/disable`)
  disableProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setEnabled(modelRouteOf(request), routeParam(request, 'profileKey'), false, request.body),
    )
  }

  @Post(`${base}/profiles/:profileKey/authorization`)
  setAuthorization(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setAuthorization(modelRouteOf(request), routeParam(request, 'profileKey'), request.body),
    )
  }

  @Get(`${base}/profiles/:profileKey/versions`)
  listVersions(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listVersions(modelRouteOf(request), routeParam(request, 'profileKey')),
    )
  }

  @Get(`${base}/credentials`)
  listCredentials(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listCredentials(modelRouteOf(request)),
    )
  }
}
