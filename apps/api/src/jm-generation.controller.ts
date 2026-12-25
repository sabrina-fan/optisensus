import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmGenerationService } from './jm-generation.service.js'
import { jmProjectRouteOf, jmTaskBase } from './jm-route.js'

@Controller()
export class JmGenerationController {
  constructor(@Inject(JmGenerationService) private readonly generation: JmGenerationService) {}

  @Get(`${jmTaskBase}/:taskId/generation`)
  readGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.readGeneration(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/generation/submit`)
  submitGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.submitGeneration(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/generation/replace`)
  replaceGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.replaceGeneration(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Get(`${jmTaskBase}/:taskId/generation/remake-preview`)
  previewRemake(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.previewRemake(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.query),
    )
  }

  @Post(`${jmTaskBase}/:taskId/generation/remake`)
  remakeGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.remakeGeneration(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/generation/refresh`)
  refreshGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.refreshGeneration(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/generation/stop`)
  stopGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.generation.stopGeneration(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }
}
