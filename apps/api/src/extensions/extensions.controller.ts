import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import type { AccessResult } from '../access-policy.js'
import { mapExtensionError } from './errors.js'
import { ExtensionsService } from './extensions.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/extensions'

type ExtensionRoute = {
  workspaceId: string
  workbench: string
  cookieHeader: string | undefined
}

function routeOf(request: FastifyRequest): ExtensionRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function extensionResult(reply: FastifyReply, action: () => Promise<AccessResult>): Promise<void> {
  return executeHttpResult(reply, 'extensions.request_failed', async () => {
    try {
      return await action()
    } catch (error) {
      throw mapExtensionError(error)
    }
  })
}

@Controller()
export class ExtensionsController {
  constructor(@Inject(ExtensionsService) private readonly extensions: ExtensionsService) {}

  @Get(base)
  discover(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const route = routeOf(request)
    return extensionResult(reply, () =>
      this.extensions.discover(route.workspaceId, route.workbench, request.query, route.cookieHeader),
    )
  }

  @Post(`${base}/invoke`)
  invoke(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const route = routeOf(request)
    return extensionResult(reply, () =>
      this.extensions.invoke(route.workspaceId, route.workbench, request.body, route.cookieHeader),
    )
  }

  @Post(`${base}/locks/upgrade`)
  upgradeLock(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const route = routeOf(request)
    return extensionResult(reply, () =>
      this.extensions.upgradeLock(route.workspaceId, route.workbench, request.body, route.cookieHeader),
    )
  }

  @Get(`${base}/outputs`)
  listOutputs(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const route = routeOf(request)
    return extensionResult(reply, () =>
      this.extensions.listOutputs(route.workspaceId, route.workbench, route.cookieHeader),
    )
  }
}
