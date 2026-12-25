import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmRoundService } from './jm-round.service.js'
import { jmProjectRouteOf, jmTaskBase } from './jm-route.js'

@Controller()
export class JmRoundController {
  constructor(@Inject(JmRoundService) private readonly rounds: JmRoundService) {}

  @Get(`${jmTaskBase}/:taskId/draft`)
  readDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.readDraft(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/draft`)
  saveDraft(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.saveDraft(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/restart`)
  restart(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.restart(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${jmTaskBase}/:taskId/rounds`)
  listRounds(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.listRounds(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Get(`${jmTaskBase}/:taskId/rounds/:roundKey/record`)
  readRoundRecord(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.readRoundRecord(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'roundKey'),
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/rounds/:roundKey/read-grants`)
  issueRoundReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.issueRoundReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'roundKey'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/save-as-template`)
  saveAsTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.saveAsTemplate(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${jmTaskBase}/:taskId/edit-script`)
  exportEditScript(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.rounds.exportEditScript(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }
}
