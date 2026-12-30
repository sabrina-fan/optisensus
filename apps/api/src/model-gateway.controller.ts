import { invocationMoneyView } from './mp-005-views.js'
import { isRecord } from './mp-005-contract.js'
import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, type HttpResult, routeParam, sendHttpFailure } from './http-result.js'
import { modelRouteOf, queryOf } from './model-http.js'
import { serveModelInvocationStream } from './model-gateway-stream.js'
import { ModelGatewayService, type ModelGatewayProjectRoute } from './model-gateway.service.js'
import { noteTrace, withRequestTrace } from './observability-context.js'

const workspaceBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench'
const base = `${workspaceBase}/models`
const projectBase = `${workspaceBase}/projects/:projectId/models`

function projectRouteOf(request: FastifyRequest): ModelGatewayProjectRoute {
  return { ...modelRouteOf(request), projectId: routeParam(request, 'projectId') }
}

function modelResult(reply: FastifyReply, event: string, run: () => Promise<HttpResult>): Promise<void> {
  return executeHttpResult(reply, event, async () => {
    const result = await run()
    const { body } = result
    if (!isRecord(body) || !body.invocation) return result
    const invocation = invocationMoneyView(body.invocation, reply.request.headers['x-optisensus-money'])
    return { ...result, body: { ...body, invocation } }
  })
}

@Controller()
export class ModelGatewayController {
  constructor(@Inject(ModelGatewayService) private readonly models: ModelGatewayService) {}

  @Get(`${base}/capabilities`)
  capabilities(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.request_failed', () =>
      this.models.capabilities(modelRouteOf(request), queryOf(request)),
    )
  }

  @Post(`${base}/invocations/stream`)
  async streamInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    await withRequestTrace(request, async () => {
      const controller = new AbortController()
      const stop = (): void => controller.abort()
      request.raw.on('close', stop)
      reply.raw.on('close', stop)
      try {
        const stream = await this.models.prepareInvocationStream(
          modelRouteOf(request),
          request.body,
          controller.signal,
        )
        await serveModelInvocationStream(stream, request, reply)
      } catch (error) {
        sendHttpFailure(reply, 'models.stream_failed', error)
        noteTrace({ httpStatus: reply.statusCode >= 400 ? reply.statusCode : 500 })
      } finally {
        request.raw.off('close', stop)
        reply.raw.off('close', stop)
      }
    })
  }

  @Post(`${base}/invocations`)
  submitInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.request_failed', () =>
      this.models.submitInvocation(modelRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/vision`)
  visionProjectSample(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.request_failed', () =>
      this.models.visionProjectSample(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/vision/recover`)
  recoverVision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.vision_recover_failed', () =>
      this.models.visionProjectSample(projectRouteOf(request), request.body, true),
    )
  }

  @Post(`${projectBase}/ocr`)
  ocrProjectSample(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.ocr_failed', () =>
      this.models.ocrProjectSample(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/depth`)
  depthProjectSample(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.depth_failed', () =>
      this.models.depthProjectSample(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/generate/preflight`)
  preflightProjectGeneration(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.generate_preflight_failed', () =>
      this.models.preflightProjectGeneration(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/generate/recover`)
  recoverImage(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.generate_recover_failed', () =>
      this.models.recoverImage(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/generate`)
  generateProjectArtifacts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.generate_failed', () =>
      this.models.generateProjectArtifacts(projectRouteOf(request), request.body),
    )
  }

  @Get(`${projectBase}/generate/:invocationId`)
  collectGeneratedArtifacts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.generate_collect_failed', () =>
      this.models.collectGeneratedArtifacts(
        projectRouteOf(request),
        routeParam(request, 'invocationId'),
        queryOf(request),
      ),
    )
  }

  @Get(`${base}/invocations/:invocationId`)
  getInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.request_failed', () =>
      this.models.getInvocation(modelRouteOf(request), routeParam(request, 'invocationId')),
    )
  }

  @Post(`${base}/invocations/:invocationId/cancel`)
  cancelInvocation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return modelResult(reply, 'models.request_failed', () =>
      this.models.cancelInvocation(modelRouteOf(request), routeParam(request, 'invocationId'), request.body),
    )
  }
}
