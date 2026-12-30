import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { AccessService } from './access-service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Controller()
export class AccessController {
  constructor(
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
  ) {}

  @Get('v1/workbench/workbenches')
  listWorkbenches(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.listWorkbenches(requestHeader(request, 'cookie')),
    )
  }

  @Get('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects')
  listProjects(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.listProjects(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Post('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects')
  createProject(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.createProject(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        request.body,
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Get('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId')
  getProject(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.getProject(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        routeParam(request, 'projectId'),
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Patch('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId')
  updateProject(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.updateProject(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        routeParam(request, 'projectId'),
        request.body,
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Get('v1/workbench/workspaces/:workspaceId/workbenches/:workbench/platform-probe')
  probeWorkbench(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.probeWorkbench(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Get('v1/workbench/admin/platform-probe')
  probePlatform(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.probePlatform(requestHeader(request, 'cookie')),
    )
  }

  @Get('v1/workbench/platform-probe')
  probeLegacy(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.probeLegacy(requestHeader(request, 'cookie')),
    )
  }
}
