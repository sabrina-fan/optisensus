import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmFinalCompositionService } from './jm-final-composition.service.js'
import { jmProjectRouteOf, jmTaskBase } from './jm-route.js'

@Controller()
export class JmFinalCompositionController {
  constructor(@Inject(JmFinalCompositionService) private readonly compositions: JmFinalCompositionService) {}

  @Get(`${jmTaskBase}/:taskId/final-compositions`)
  listFinalCompositions(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.compositions.listFinalCompositions(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/final-compositions`)
  composeFinalVideo(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.compositions.composeFinalVideo(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/final-compositions/:compositionId/read-grants`)
  issueFinalCompositionReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.compositions.issueFinalCompositionReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'compositionId'),
        request.body,
      ),
    )
  }
}
