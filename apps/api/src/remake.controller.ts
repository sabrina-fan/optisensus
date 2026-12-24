import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { RemakeService, type RemakeRoute } from './remake.service.js'

const base =
  'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-references'

function routeOf(request: FastifyRequest): RemakeRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class RemakeController {
  constructor(@Inject(RemakeService) private readonly remakes: RemakeService) {}

  @Post(base)
  importReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.importReference(routeOf(request), request.body),
    )
  }

  @Get(base)
  listReferences(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.listReferences(routeOf(request)),
    )
  }

  @Get(`${base}/:referenceId`)
  getReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.getReference(routeOf(request), routeParam(request, 'referenceId')),
    )
  }

  @Post(`${base}/:referenceId/frames`)
  createFrame(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.createFrame(routeOf(request), routeParam(request, 'referenceId'), request.body),
    )
  }

  @Get(`${base}/:referenceId/frames`)
  listFrames(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.listFrames(routeOf(request), routeParam(request, 'referenceId')),
    )
  }

  @Get(`${base}/:referenceId/frames/:frameId`)
  getFrame(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.getFrame(
        routeOf(request),
        routeParam(request, 'referenceId'),
        routeParam(request, 'frameId'),
      ),
    )
  }

  @Post(`${base}/:referenceId/frames/:frameId/reconcile`)
  reconcileFrame(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake.request_failed', () =>
      this.remakes.reconcileFrame(
        routeOf(request),
        routeParam(request, 'referenceId'),
        routeParam(request, 'frameId'),
      ),
    )
  }
}
