import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { ScriptPairingDraftService } from './script-pairing-draft.service.js'
import type { ScriptPairingRoute } from './script-pairing-http-support.js'
import { ScriptPairingHttpService } from './script-pairing-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/script-pairings'

function routeOf(request: FastifyRequest): ScriptPairingRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class ScriptPairingController {
  constructor(
    @Inject(ScriptPairingHttpService) private readonly pairing: ScriptPairingHttpService,
    @Inject(ScriptPairingDraftService) private readonly drafts: ScriptPairingDraftService,
  ) {}

  @Get(base)
  board(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.board(routeOf(request)),
    )
  }

  @Post(`${base}/videos`)
  addVideo(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.addVideo(routeOf(request), request.body),
    )
  }

  @Post(`${base}/videos/:videoId/choice`)
  setChoice(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.setChoice(routeOf(request), routeParam(request, 'videoId'), request.body),
    )
  }

  @Post(`${base}/videos/:videoId/manuscript`)
  saveManuscript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.saveManuscript(routeOf(request), routeParam(request, 'videoId'), request.body),
    )
  }

  @Post(`${base}/videos/:videoId/transcriptions`)
  transcribe(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.drafts.transcribe(routeOf(request), routeParam(request, 'videoId'), request.body),
    )
  }

  @Post(`${base}/videos/:videoId/draft/refresh`)
  refreshDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.drafts.refreshDraft(routeOf(request), routeParam(request, 'videoId')),
    )
  }

  @Post(`${base}/videos/:videoId/draft/corrections`)
  saveCorrections(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.drafts.saveCorrections(routeOf(request), routeParam(request, 'videoId'), request.body),
    )
  }

  @Post(`${base}/scripts`)
  addScript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.addScript(routeOf(request), request.body),
    )
  }

  @Post(`${base}/scripts/:scriptId/rename`)
  renameScript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.renameScript(routeOf(request), routeParam(request, 'scriptId'), request.body),
    )
  }

  @Post(`${base}/scripts/:scriptId/remove`)
  removeScript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'script_pairing.request_failed', () =>
      this.pairing.removeScript(routeOf(request), routeParam(request, 'scriptId')),
    )
  }
}
