import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { AgentEvaluationService, type EvaluationRoute } from './http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/evaluations'

function routeOf(request: FastifyRequest): EvaluationRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class AgentEvaluationController {
  constructor(@Inject(AgentEvaluationService) private readonly evaluations: AgentEvaluationService) {}

  @Post(`${base}/batches`)
  createBatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'agent_evaluation.request_failed', () =>
      this.evaluations.createBatch(routeOf(request), request.body),
    )
  }

  @Get(`${base}/batches`)
  listBatches(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'agent_evaluation.request_failed', () =>
      this.evaluations.listBatches(routeOf(request)),
    )
  }

  @Get(`${base}/batches/:batchId`)
  getBatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'agent_evaluation.request_failed', () =>
      this.evaluations.getBatch(routeOf(request), routeParam(request, 'batchId')),
    )
  }

  @Post(`${base}/batches/:batchId/run`)
  runBatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'agent_evaluation.request_failed', () =>
      this.evaluations.runBatch(routeOf(request), routeParam(request, 'batchId'), request.body),
    )
  }

  @Post(`${base}/batches/:batchId/records/:recordId/review`)
  reviewRecord(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'agent_evaluation.request_failed', () =>
      this.evaluations.reviewRecord(
        routeOf(request),
        routeParam(request, 'batchId'),
        routeParam(request, 'recordId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/batches/:batchId/export`)
  exportBatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'agent_evaluation.request_failed', () =>
      this.evaluations.exportBatch(routeOf(request), routeParam(request, 'batchId'), request.body),
    )
  }
}
