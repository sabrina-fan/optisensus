import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyRequest, FastifyReply } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.ts'
import { BundleService } from './bundle.service.ts'

const admin = 'v1/admin/bundles'
const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/bundles'
function route(req: FastifyRequest) {
  return {
    workspaceId: routeParam(req, 'workspaceId'),
    workbench: routeParam(req, 'workbench'),
    cookieHeader: requestHeader(req, 'cookie'),
  }
}

@Controller()
export class BundleController {
  constructor(@Inject(BundleService) private readonly service: BundleService) {}

  @Get(admin)
  history(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.history', () =>
      this.service.admin(requestHeader(req, 'cookie'), 'history', undefined),
    )
  }

  @Get(admin + '/:release')
  report(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.report', () =>
      this.service.admin(requestHeader(req, 'cookie'), 'report', routeParam(req, 'release')),
    )
  }

  @Post(admin + '/preflight')
  preflight(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.preflight', () =>
      this.service.admin(requestHeader(req, 'cookie'), 'preflight', req.body),
    )
  }

  @Post(admin + '/publish')
  publish(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.publish', () =>
      this.service.admin(requestHeader(req, 'cookie'), 'publish', req.body),
    )
  }

  @Post(admin + '/:release/withdraw')
  withdraw(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.withdraw', () =>
      this.service.admin(requestHeader(req, 'cookie'), 'withdraw', routeParam(req, 'release')),
    )
  }

  @Get(base)
  list(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.list', () =>
      this.service.read(route(req), { range: requestHeader(req, 'range') }),
    )
  }

  @Get(base + '/:id')
  item(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.item', () =>
      this.service.read(route(req), { id: routeParam(req, 'id'), range: requestHeader(req, 'range') }),
    )
  }

  @Get(base + '/:id/media/:media')
  media(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.media', () =>
      this.service.read(route(req), {
        id: routeParam(req, 'id'),
        media: routeParam(req, 'media'),
        range: requestHeader(req, 'range'),
      }),
    )
  }

  @Post(base + '/:id/copy')
  copy(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.copy', () =>
      this.service.write(route(req), 'copy', routeParam(req, 'id'), req.body),
    )
  }

  @Post(base + '/:id/save')
  save(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    return executeHttpResult(reply, 'bundles.save', () =>
      this.service.write(route(req), 'save', routeParam(req, 'id'), req.body),
    )
  }
}
