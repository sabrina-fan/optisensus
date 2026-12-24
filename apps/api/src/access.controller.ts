import { Controller, Delete, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { AccessService } from './access-service.js'
import { InvitationService } from './invitation.service.js'
import { WorkbenchAccessService } from './workbench-access.service.js'

@Controller()
export class AccessController {
  constructor(
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(InvitationService) private readonly invitations: InvitationService,
    @Inject(WorkbenchAccessService) private readonly workbench: WorkbenchAccessService,
  ) {}

  @Post('v1/admin/workspaces')
  createWorkspace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.createWorkspace(
        request.body,
        requestHeader(request, 'authorization'),
        requestHeader(request, 'x-optisensus-admin-token'),
      ),
    )
  }

  @Get('v1/workspaces/:workspaceId')
  getWorkspace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.getWorkspace(routeParam(request, 'workspaceId'), requestHeader(request, 'cookie')),
    )
  }

  @Post('v1/workspaces/:workspaceId/invitations')
  invite(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.invitations.invite(
        routeParam(request, 'workspaceId'),
        request.body,
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Get('v1/invitations')
  listInvitations(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.invitations.listInvitations(requestHeader(request, 'cookie')),
    )
  }

  @Post('v1/invitations/:id/accept')
  acceptInvitation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.invitations.acceptInvitation(routeParam(request, 'id'), requestHeader(request, 'cookie')),
    )
  }

  @Patch('v1/workspaces/:workspaceId/members/:userId')
  updateMemberRole(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.updateMemberRole(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'userId'),
        request.body,
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Delete('v1/workspaces/:workspaceId/members/:userId')
  removeMember(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.removeMember(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'userId'),
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Post('v1/workspaces/:workspaceId/entitlements')
  grantEntitlement(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.grantEntitlement(
        routeParam(request, 'workspaceId'),
        request.body,
        requestHeader(request, 'cookie'),
      ),
    )
  }

  @Delete('v1/workspaces/:workspaceId/entitlements/:workbench')
  revokeEntitlement(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.access.revokeEntitlement(
        routeParam(request, 'workspaceId'),
        routeParam(request, 'workbench'),
        requestHeader(request, 'cookie'),
      ),
    )
  }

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

  @Get('v1/workbench/platform-probe')
  probeLegacy(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'access.request_failed', () =>
      this.workbench.probeLegacy(requestHeader(request, 'cookie')),
    )
  }
}
