import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { PersonalAssetsService, type PersonalAssetsRoute } from './service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/personal-assets'

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

function routeOf(request: FastifyRequest): PersonalAssetsRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class PersonalAssetsController {
  constructor(@Inject(PersonalAssetsService) private readonly assets: PersonalAssetsService) {}

  @Get(base)
  list(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.list(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/entries/:entryId/model`)
  model(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.model(routeOf(request), routeParam(request, 'entryId')),
    )
  }

  @Post(`${base}/entries`)
  createEntry(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.createEntry(routeOf(request), request.body),
    )
  }

  @Post(`${base}/entries/:entryId/update`)
  updateEntry(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.updateEntry(routeOf(request), routeParam(request, 'entryId'), request.body),
    )
  }

  @Post(`${base}/entries/:entryId/delete`)
  deleteEntry(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.deleteEntry(routeOf(request), routeParam(request, 'entryId'), request.body),
    )
  }

  @Post(`${base}/entries/:entryId/read-grants`)
  readGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.readGrant(routeOf(request), routeParam(request, 'entryId'), request.body),
    )
  }

  @Post(`${base}/entries/:entryId/references`)
  createReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.createReference(routeOf(request), routeParam(request, 'entryId'), request.body),
    )
  }

  @Post(`${base}/entries/:entryId/references/:referenceId/delete`)
  deleteReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.deleteReference(
        routeOf(request),
        routeParam(request, 'entryId'),
        routeParam(request, 'referenceId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/sync`)
  sync(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.sync(routeOf(request), request.body),
    )
  }

  @Post(`${base}/import`)
  importPackage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.importPackage(routeOf(request), request.body),
    )
  }

  @Post(`${base}/export`)
  exportPackage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.exportPackage(routeOf(request), request.body),
    )
  }

  @Post(`${base}/reconcile`)
  reconcile(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'personal_assets.request_failed', () =>
      this.assets.reconcile(routeOf(request), request.body),
    )
  }
}
