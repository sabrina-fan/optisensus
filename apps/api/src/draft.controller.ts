import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { DraftService } from './draft.service.js'
import type { AssetRoute } from './asset-views.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/drafts'

function routeOf(request: FastifyRequest): AssetRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class DraftController {
  constructor(@Inject(DraftService) private readonly drafts: DraftService) {}

  @Get(base)
  listDrafts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () => this.drafts.listDrafts(routeOf(request)))
  }

  @Post(base)
  createDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.createDraft(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:draftId`)
  getDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.getDraft(routeOf(request), routeParam(request, 'draftId')),
    )
  }

  @Post(`${base}/:draftId/versions`)
  saveVersion(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.saveVersion(routeOf(request), routeParam(request, 'draftId'), request.body),
    )
  }

  @Post(`${base}/:draftId/reconcile`)
  reconcile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.reconcile(routeOf(request), routeParam(request, 'draftId')),
    )
  }

  @Post(`${base}/:draftId/authorization`)
  reauthorize(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.reauthorize(routeOf(request), routeParam(request, 'draftId')),
    )
  }

  @Post(`${base}/:draftId/publish`)
  publish(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.publish(routeOf(request), routeParam(request, 'draftId')),
    )
  }

  @Post(`${base}/:draftId/render-requests`)
  render(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.render(routeOf(request), routeParam(request, 'draftId'), request.body),
    )
  }

  @Post(`${base}/:draftId/playback-grants`)
  playbackGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.playbackGrant(routeOf(request), routeParam(request, 'draftId'), request.body),
    )
  }

  @Post(`${base}/:draftId/download-grants`)
  downloadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'drafts.request_failed', () =>
      this.drafts.downloadGrant(routeOf(request), routeParam(request, 'draftId'), request.body),
    )
  }
}
