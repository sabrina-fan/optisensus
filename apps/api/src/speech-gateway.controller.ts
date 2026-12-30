import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { SpeechGatewayService, type SpeechGatewayRoute } from './speech-gateway.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/transcriptions'
const analysesBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/analyses'
const synthesesBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/speech/syntheses'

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

  @Post('v1/workbench/workspaces/:workspaceId/workbenches/ic/projects/:projectId/speech/voice-clones/:action')
  voiceClone(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.voiceClone(
        {
          workspaceId: routeParam(request, 'workspaceId'),
          workbench: 'ic',
          cookieHeader: requestHeader(request, 'cookie'),
          projectId: routeParam(request, 'projectId'),
        },
        routeParam(request, 'action'),
        request.body,
        request.query,
      ),
    )
  }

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

  @Post(analysesBase)
  submitAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.submitAnalysis(routeOf(request), request.body),
    )
  }

  @Get(`${analysesBase}/:analysisId`)
  getAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.getAnalysis(routeOf(request), routeParam(request, 'analysisId')),
    )
  }

  @Post(`${analysesBase}/:analysisId/cancel`)
  cancelAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.cancelAnalysis(routeOf(request), routeParam(request, 'analysisId'), request.body),
    )
  }

  @Post(synthesesBase)
  submitSynthesis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.submitSynthesis(routeOf(request), request.body),
    )
  }

  @Get(`${synthesesBase}/:synthesisId`)
  getSynthesis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'speech.request_failed', () =>
      this.speech.getSynthesis(routeOf(request), routeParam(request, 'synthesisId')),
    )
  }
}
