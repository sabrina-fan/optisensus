import { history, runVision, sessionFrames } from './reference-proposals/vision-sessions.js'
import { ReferenceContextService } from './reference-context.service.js'
import { ReferenceModelService } from './reference-model.service.js'
import { ReferencePlatformService } from './reference-platform.service.js'
import { referenceActorOf } from './reference-http-support.js'
import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import type { ReferenceRoute } from './reference-http-support.js'
import { ReferenceHttpService } from './reference-http.service.js'

const base =
  'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/reference-proposals'

function routeOf(request: FastifyRequest): ReferenceRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class ReferenceController {
  constructor(
    @Inject(ReferenceHttpService) private readonly reference: ReferenceHttpService,
    @Inject(ReferenceContextService) private readonly context: ReferenceContextService,
    @Inject(ReferenceModelService) private readonly model: ReferenceModelService,
    @Inject(ReferencePlatformService) private readonly platform: ReferencePlatformService,
  ) {}

  @Get(base)
  overview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.overview(routeOf(request)),
    )
  }

  @Get(`${base}/vision`)
  visionHistory(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.context.run(routeOf(request), 'read_reference_vision', false, (scope) =>
        history(this.context, referenceActorOf(scope)),
      ),
    )
  }

  @Get(`${base}/vision/:id/frames`)
  visionFrames(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.context.run(routeOf(request), 'read_reference_vision', false, (scope) =>
        sessionFrames(this.context, this.platform, referenceActorOf(scope), routeParam(request, 'id')),
      ),
    )
  }

  @Post(`${base}/vision`)
  vision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.context.run(routeOf(request), 'analyze_reference_vision', true, (scope) =>
        runVision(
          { context: this.context, platform: this.platform, model: this.model },
          referenceActorOf(scope),
          request.body,
        ),
      ),
    )
  }

  @Post(`${base}/analyses`)
  analyze(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.analyze(routeOf(request), request.body),
    )
  }

  @Get(`${base}/analyses/:analysisId`)
  getAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.getAnalysis(routeOf(request), routeParam(request, 'analysisId')),
    )
  }

  @Post(`${base}/analyses/:analysisId/proposals`)
  createProposal(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.createProposal(routeOf(request), routeParam(request, 'analysisId'), request.body),
    )
  }

  @Post(`${base}/layout-proposals`)
  createLayoutProposal(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.createLayoutProposal(routeOf(request), request.body),
    )
  }

  @Get(`${base}/proposals/:proposalId`)
  getProposal(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.getProposal(routeOf(request), routeParam(request, 'proposalId')),
    )
  }

  @Patch(`${base}/proposals/:proposalId`)
  editProposal(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.editProposal(routeOf(request), routeParam(request, 'proposalId'), request.body),
    )
  }

  @Post(`${base}/proposals/:proposalId/activate`)
  activateProposal(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'reference.request_failed', () =>
      this.reference.activateProposal(routeOf(request), routeParam(request, 'proposalId'), request.body),
    )
  }
}
