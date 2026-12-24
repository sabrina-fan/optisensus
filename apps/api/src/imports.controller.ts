import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.ts'
import { ImportsService, type ImportsRoute } from './imports.service.ts'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/imports'

function routeOf(request: FastifyRequest): ImportsRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class ImportsController {
  constructor(@Inject(ImportsService) private readonly imports: ImportsService) {}

  @Post(`${base}/preflight`)
  preflight(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'imports.request_failed', () =>
      this.imports.preflight(routeOf(request), request.body),
    )
  }

  @Post(`${base}/confirm`)
  confirm(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'imports.request_failed', () =>
      this.imports.confirm(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:importId`)
  getImport(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'imports.request_failed', () =>
      this.imports.getImport(routeOf(request), routeParam(request, 'importId')),
    )
  }
}
