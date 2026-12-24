import { Controller, Delete, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { AssetService, type AssetRoute } from './asset.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/assets'

function routeOf(request: FastifyRequest): AssetRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class AssetController {
  constructor(@Inject(AssetService) private readonly assets: AssetService) {}

  @Post(`${base}/uploads`)
  createUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.createUpload(routeOf(request), request.body),
    )
  }

  @Get(`${base}/uploads/:uploadId`)
  getUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.getUpload(routeOf(request), routeParam(request, 'uploadId')),
    )
  }

  @Post(`${base}/uploads/:uploadId/grant`)
  renewUploadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.renewUploadGrant(routeOf(request), routeParam(request, 'uploadId')),
    )
  }

  @Post(`${base}/uploads/:uploadId/complete`)
  completeUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.completeUpload(routeOf(request), routeParam(request, 'uploadId'), request.body),
    )
  }

  @Post(`${base}/reconcile`)
  reconcileOutbox(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.outboxReconcile(routeOf(request)),
    )
  }

  @Get(base)
  listAssets(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () => this.assets.listAssets(routeOf(request)))
  }

  @Post(`${base}/:assetId/replace`)
  replaceAsset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.replaceAsset(routeOf(request), routeParam(request, 'assetId'), request.body),
    )
  }

  @Get(`${base}/:assetId`)
  getAsset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.getAsset(routeOf(request), routeParam(request, 'assetId')),
    )
  }

  @Patch(`${base}/:assetId`)
  updateAsset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.updateAsset(routeOf(request), routeParam(request, 'assetId'), request.body),
    )
  }

  @Delete(`${base}/:assetId`)
  deleteAsset(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.deleteAsset(routeOf(request), routeParam(request, 'assetId')),
    )
  }

  @Post(`${base}/:assetId/references`)
  attachReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.attachReference(routeOf(request), routeParam(request, 'assetId'), request.body),
    )
  }

  @Delete(`${base}/:assetId/references/:referenceId`)
  deleteReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.deleteReference(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'referenceId'),
      ),
    )
  }

  @Post(`${base}/:assetId/references/:referenceId/reconcile`)
  reconcileReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.reconcileReference(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'referenceId'),
      ),
    )
  }

  @Post(`${base}/:assetId/versions/:versionId/read-grants`)
  issueReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.issueReadGrant(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'versionId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:assetId/versions/:versionId/preview`)
  ensurePreviewProxy(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.ensurePreviewProxy(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'versionId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:assetId/versions/:versionId/preview/map`)
  mapPreviewTime(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.mapPreviewTime(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'versionId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:assetId/versions/:versionId/preview/lease/release`)
  releasePreviewLease(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.releasePreviewLease(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'versionId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:assetId/versions/:versionId/preview/cleanup`)
  cleanupPreviewProxy(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'assets.request_failed', () =>
      this.assets.cleanupPreviewProxy(
        routeOf(request),
        routeParam(request, 'assetId'),
        routeParam(request, 'versionId'),
        request.body,
      ),
    )
  }
}
