import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { RenderSandboxService, type RenderSandboxRoute } from './render-sandbox.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/render-sandbox'

function routeOf(request: FastifyRequest): RenderSandboxRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class RenderSandboxController {
  constructor(@Inject(RenderSandboxService) private readonly renderSandbox: RenderSandboxService) {}

  @Get(`${base}/engines`)
  listEngines(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'render.engines_failed', () =>
      this.renderSandbox.listEngines(routeOf(request)),
    )
  }

  @Post(`${base}/ast-check`)
  checkFragment(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'render.ast_check_failed', () =>
      this.renderSandbox.checkFragment(routeOf(request), request.body),
    )
  }

  @Post(`${base}/preflight`)
  preflightRecipe(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'render.preflight_failed', () =>
      this.renderSandbox.preflightRecipe(routeOf(request), request.body),
    )
  }
}
