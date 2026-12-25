import { Controller, Get, Inject, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { AdminConsoleService } from './admin-console.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/admin'

@Controller()
export class AdminConsoleController {
  constructor(@Inject(AdminConsoleService) private readonly admin: AdminConsoleService) {}

  @Get(`${base}/users`)
  listUsers(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'admin-console.request_failed', () =>
      this.admin.listUsers(routeParam(request, 'workspaceId'), requestHeader(request, 'cookie')),
    )
  }

  @Get(`${base}/settings`)
  getSettings(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'admin-console.request_failed', () =>
      this.admin.getSettings(routeParam(request, 'workspaceId'), requestHeader(request, 'cookie')),
    )
  }

  @Put(`${base}/settings`)
  updateSettings(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'admin-console.request_failed', () =>
      this.admin.updateSettings(
        routeParam(request, 'workspaceId'),
        request.body,
        requestHeader(request, 'cookie'),
      ),
    )
  }
}
