import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { SpeechGatewayService, type SpeechGatewayRoute } from './speech-gateway.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions'

function routeOf(request: FastifyRequest): SpeechGatewayRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class SpeechGatewayController {
  constructor(@Inject(SpeechGatewayService) private readonly speech: SpeechGatewayService) {}

  @Post(base)
  submitTranscription(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.submitTranscription(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:transcriptionId`)
  getTranscription(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.getTranscription(routeOf(request), routeParam(request, 'transcriptionId')),
    )
  }

  @Post(`${base}/:transcriptionId/cancel`)
  cancelTranscription(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.cancelTranscription(routeOf(request), routeParam(request, 'transcriptionId'), request.body),
    )
  }
}
