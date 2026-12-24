import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { TemplateService, type TemplateRoute } from './template.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/templates'

function routeOf(request: FastifyRequest): TemplateRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

@Controller()
export class TemplateController {
  constructor(@Inject(TemplateService) private readonly templates: TemplateService) {}

  @Get(base)
  listTemplates(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'templates.request_failed', () =>
      this.templates.listTemplates(routeOf(request), queryOf(request)),
    )
  }

  @Post(base)
  createTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'templates.request_failed', () =>
      this.templates.createTemplate(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:templateId`)
  readTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'templates.request_failed', () =>
      this.templates.readTemplate(routeOf(request), routeParam(request, 'templateId'), queryOf(request)),
    )
  }

  @Patch(`${base}/:templateId`)
  updateTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'templates.request_failed', () =>
      this.templates.updateTemplate(routeOf(request), routeParam(request, 'templateId'), request.body),
    )
  }

  @Post(`${base}/:templateId/copy`)
  copyTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'templates.request_failed', () =>
      this.templates.copyTemplate(routeOf(request), routeParam(request, 'templateId'), request.body),
    )
  }

  @Post(`${base}/:templateId/retire`)
  retireTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'templates.request_failed', () =>
      this.templates.retireTemplate(routeOf(request), routeParam(request, 'templateId'), request.body),
    )
  }
}
