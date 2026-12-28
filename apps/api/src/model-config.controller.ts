import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { modelRouteOf, queryOf } from './model-http.js'
import { ModelConfigService, type PlatformAdminAuth } from './model-config.service.js'

const workbenchBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/admin'
const platformBase = 'v1/platform/models/admin'

function adminAuthOf(request: FastifyRequest): PlatformAdminAuth {
  return { cookieHeader: requestHeader(request, 'cookie') }
}

@Controller()
export class ModelConfigController {
  constructor(@Inject(ModelConfigService) private readonly config: ModelConfigService) {}

  @Get(`${platformBase}/prices`)
  prices(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.prices(adminAuthOf(request), queryOf(request)),
    )
  }

  @Post(`${platformBase}/prices`)
  publishEstimate(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.publishEstimate(adminAuthOf(request), request.body),
    )
  }

  @Get(`${platformBase}/profiles`)
  listPlatformProfiles(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listProfiles(adminAuthOf(request), undefined, queryOf(request)),
    )
  }

  @Post(`${platformBase}/profiles`)
  createPlatformProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.createProfile(adminAuthOf(request), undefined, request.body),
    )
  }

  @Get(`${platformBase}/profiles/:profileKey`)
  getPlatformProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.getProfile(adminAuthOf(request), undefined, routeParam(request, 'profileKey')),
    )
  }

  @Put(`${platformBase}/profiles/:profileKey`)
  updatePlatformDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.updateDraft(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Post(`${platformBase}/profiles/:profileKey/publish`)
  publishPlatformProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.publishProfile(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Post(`${platformBase}/profiles/:profileKey/rollback`)
  rollbackPlatformProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.rollbackProfile(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Post(`${platformBase}/profiles/:profileKey/enable`)
  enablePlatformProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setEnabled(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'profileKey'),
        true,
        request.body,
      ),
    )
  }

  @Post(`${platformBase}/profiles/:profileKey/disable`)
  disablePlatformProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setEnabled(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'profileKey'),
        false,
        request.body,
      ),
    )
  }

  @Post(`${platformBase}/profiles/:profileKey/authorization`)
  setPlatformAuthorization(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setAuthorization(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Get(`${platformBase}/profiles/:profileKey/versions`)
  listPlatformVersions(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listVersions(adminAuthOf(request), undefined, routeParam(request, 'profileKey')),
    )
  }

  @Get(`${platformBase}/credentials`)
  listPlatformCredentials(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listCredentials(adminAuthOf(request), undefined),
    )
  }

  @Post(`${platformBase}/credentials`)
  createPlatformCredential(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.createCredential(adminAuthOf(request), undefined, request.body),
    )
  }

  @Post(`${platformBase}/credentials/:alias/rotate`)
  rotatePlatformCredential(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.rotateCredential(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'alias'),
        request.body,
      ),
    )
  }

  @Post(`${platformBase}/credentials/:alias/revoke`)
  revokePlatformCredential(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.revokeCredential(
        adminAuthOf(request),
        undefined,
        routeParam(request, 'alias'),
        request.body,
      ),
    )
  }

  @Get(`${workbenchBase}/profiles`)
  listProfiles(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listProfiles(adminAuthOf(request), modelRouteOf(request), queryOf(request)),
    )
  }

  @Post(`${workbenchBase}/profiles`)
  createProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.createProfile(adminAuthOf(request), modelRouteOf(request), request.body),
    )
  }

  @Get(`${workbenchBase}/profiles/:profileKey`)
  getProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.getProfile(adminAuthOf(request), modelRouteOf(request), routeParam(request, 'profileKey')),
    )
  }

  @Put(`${workbenchBase}/profiles/:profileKey`)
  updateDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.updateDraft(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Post(`${workbenchBase}/profiles/:profileKey/publish`)
  publishProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.publishProfile(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Post(`${workbenchBase}/profiles/:profileKey/rollback`)
  rollbackProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.rollbackProfile(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Post(`${workbenchBase}/profiles/:profileKey/enable`)
  enableProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setEnabled(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
        true,
        request.body,
      ),
    )
  }

  @Post(`${workbenchBase}/profiles/:profileKey/disable`)
  disableProfile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setEnabled(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
        false,
        request.body,
      ),
    )
  }

  @Post(`${workbenchBase}/profiles/:profileKey/authorization`)
  setAuthorization(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.setAuthorization(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
        request.body,
      ),
    )
  }

  @Get(`${workbenchBase}/profiles/:profileKey/versions`)
  listVersions(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listVersions(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'profileKey'),
      ),
    )
  }

  @Get(`${workbenchBase}/credentials`)
  listCredentials(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.listCredentials(adminAuthOf(request), modelRouteOf(request)),
    )
  }

  @Post(`${workbenchBase}/credentials`)
  createCredential(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.createCredential(adminAuthOf(request), modelRouteOf(request), request.body),
    )
  }

  @Post(`${workbenchBase}/credentials/:alias/rotate`)
  rotateCredential(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.rotateCredential(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'alias'),
        request.body,
      ),
    )
  }

  @Post(`${workbenchBase}/credentials/:alias/revoke`)
  revokeCredential(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'model-config.request_failed', () =>
      this.config.revokeCredential(
        adminAuthOf(request),
        modelRouteOf(request),
        routeParam(request, 'alias'),
        request.body,
      ),
    )
  }
}
