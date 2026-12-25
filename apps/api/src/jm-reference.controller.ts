import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmReferenceService } from './jm-reference.service.js'
import { jmProjectRouteOf, jmTaskBase } from './jm-route.js'

@Controller()
export class JmReferenceController {
  constructor(@Inject(JmReferenceService) private readonly references: JmReferenceService) {}

  @Get(`${jmTaskBase}/:taskId/references`)
  readReferences(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.readReferences(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/references/:role/uploads`)
  createReferenceUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.createReferenceUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/references/:role/uploads/:uploadId/complete`)
  completeReferenceUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.completeReferenceUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/references/:role/attach`)
  attachReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.attachReference(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/references/:role/remove`)
  removeReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.removeReference(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/references/reconfirm`)
  reconfirmReferences(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.reconfirmReferences(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/references/:role/read-grants`)
  issueReferenceReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.issueReferenceReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/wardrobe/extract`)
  extractWardrobe(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.extractWardrobe(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/wardrobe/read-grants`)
  issueWardrobeReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.issueWardrobeReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/copy-appearance`)
  copyAppearance(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.references.copyAppearance(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }
}
