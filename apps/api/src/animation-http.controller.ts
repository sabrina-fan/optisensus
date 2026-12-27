import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { AnimationRoute } from './animation-http-support.js'
import { EditorDatabaseService } from './editor-database.service.js'
import { ScriptPairingDatabaseService } from './script-pairing-database.service.js'
import { EditorPauseTrimService } from './editor-pause-trim.service.js'
import type { SpokenServices } from './animation-spoken.js'
import { AnimationHttpService } from './animation-http.service.js'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/animations'

function routeOf(request: FastifyRequest): AnimationRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class AnimationController {
  private readonly spoken: SpokenServices

  constructor(
    @Inject(AnimationHttpService) private readonly animation: AnimationHttpService,
    @Inject(EditorDatabaseService) editor: EditorDatabaseService,
    @Inject(ScriptPairingDatabaseService) pairing: ScriptPairingDatabaseService,
    @Inject(EditorPauseTrimService) pauses: EditorPauseTrimService,
  ) {
    this.spoken = { editor, pairing, pauses }
  }

  @Post(`${base}/spoken/prepare`)
  prepareSpoken(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.prepareSpoken(routeOf(request), request.body, this.spoken),
    )
  }

  @Get(`${base}/recipes`)
  recipes(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.recipes(routeOf(request)),
    )
  }

  @Get(`${base}/snapshots`)
  listSnapshots(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.listSnapshots(routeOf(request)),
    )
  }

  @Post(`${base}/snapshots`)
  createSnapshot(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.createSnapshot(routeOf(request), request.body),
    )
  }

  @Get(`${base}/snapshots/:snapshotId`)
  getSnapshot(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.getSnapshot(routeOf(request), routeParam(request, 'snapshotId')),
    )
  }

  @Post(`${base}/snapshots/:snapshotId/preview`)
  renderPreview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.renderPreview(routeOf(request), routeParam(request, 'snapshotId')),
    )
  }

  @Post(`${base}/snapshots/:snapshotId/render`)
  renderFinal(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.renderFinal(routeOf(request), routeParam(request, 'snapshotId')),
    )
  }

  @Get(`${base}/snapshots/:snapshotId/consistency`)
  consistency(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.consistency(routeOf(request), routeParam(request, 'snapshotId')),
    )
  }

  @Get(`${base}/renders/:renderId`)
  getRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.getRender(routeOf(request), routeParam(request, 'renderId')),
    )
  }

  @Post(`${base}/renders/:renderId/verify`)
  verifyRender(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'animation.request_failed', () =>
      this.animation.verifyRender(routeOf(request), routeParam(request, 'renderId')),
    )
  }
}
