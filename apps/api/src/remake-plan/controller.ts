import { Controller, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.js'
import { RemakePlanHttpService } from './http.service.ts'
import type { RemakeRoute } from './types.ts'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/remake-plans'

function routeOf(request: FastifyRequest): RemakeRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryReferenceId(request: FastifyRequest): string | undefined {
  const query = request.query as Record<string, unknown> | undefined
  const value = query?.referenceId
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

@Controller()
export class RemakePlanController {
  constructor(@Inject(RemakePlanHttpService) private readonly plans: RemakePlanHttpService) {}

  @Get(`${base}/engines`)
  engines(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () => this.plans.engines(routeOf(request)))
  }

  @Get(base)
  listPlans(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.listPlans(routeOf(request), queryReferenceId(request)),
    )
  }

  @Post(base)
  createPlan(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.createPlan(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:planId`)
  getPlan(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.getPlan(routeOf(request), routeParam(request, 'planId')),
    )
  }

  @Patch(`${base}/:planId`)
  updatePlan(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.updatePlan(routeOf(request), routeParam(request, 'planId'), request.body),
    )
  }

  @Post(`${base}/:planId/analyze`)
  reanalyze(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.reanalyze(routeOf(request), routeParam(request, 'planId'), request.body),
    )
  }

  @Post(`${base}/:planId/analysis/reconcile`)
  reconcileAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.reconcileAnalysis(routeOf(request), routeParam(request, 'planId'), request.body),
    )
  }

  @Post(`${base}/:planId/analysis/cancel`)
  cancelAnalysis(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.cancelAnalysis(routeOf(request), routeParam(request, 'planId'), request.body),
    )
  }

  @Post(`${base}/:planId/shots/:shotIndex/review`)
  reviewShot(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.reviewShot(
        routeOf(request),
        routeParam(request, 'planId'),
        routeParam(request, 'shotIndex'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:planId/previews`)
  createPreview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.createPreview(routeOf(request), routeParam(request, 'planId'), request.body),
    )
  }

  @Post(`${base}/:planId/exports`)
  createExport(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.createExport(routeOf(request), routeParam(request, 'planId'), request.body),
    )
  }

  @Get(`${base}/:planId/runs`)
  listRuns(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.listRuns(routeOf(request), routeParam(request, 'planId')),
    )
  }

  @Get(`${base}/:planId/runs/:runId`)
  getRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.getRun(routeOf(request), routeParam(request, 'planId'), routeParam(request, 'runId')),
    )
  }

  @Post(`${base}/:planId/runs/:runId/cancel`)
  cancelRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.cancelRun(
        routeOf(request),
        routeParam(request, 'planId'),
        routeParam(request, 'runId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:planId/runs/:runId/recover`)
  recoverRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.recoverRun(
        routeOf(request),
        routeParam(request, 'planId'),
        routeParam(request, 'runId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/:planId/runs/:runId/download-grants`)
  downloadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'remake_plan.request_failed', () =>
      this.plans.downloadGrant(
        routeOf(request),
        routeParam(request, 'planId'),
        routeParam(request, 'runId'),
        request.body,
      ),
    )
  }
}
