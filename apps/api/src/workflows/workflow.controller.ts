import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from '../http-result.ts'
import { WorkflowService } from './workflow.service.ts'
import type { WorkflowRoute } from './types.ts'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/workflows'

function routeOf(request: FastifyRequest): WorkflowRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class WorkflowController {
  constructor(@Inject(WorkflowService) private readonly workflows: WorkflowService) {}

  @Get(`${base}/samples`)
  samples(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.samples(routeOf(request)),
    )
  }

  @Post(base)
  createWorkflow(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.createWorkflow(routeOf(request), request.body),
    )
  }

  @Get(base)
  listWorkflows(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.listWorkflows(routeOf(request), request.query),
    )
  }

  @Get(`${base}/runs`)
  listRuns(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.listRuns(routeOf(request)),
    )
  }

  @Get(`${base}/runs/:runId`)
  getRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.getRun(routeOf(request), routeParam(request, 'runId')),
    )
  }

  @Post(`${base}/runs/:runId/advance`)
  advanceRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.advanceRun(routeOf(request), routeParam(request, 'runId')),
    )
  }

  @Post(`${base}/runs/:runId/resume`)
  resumeRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.resumeRun(routeOf(request), routeParam(request, 'runId')),
    )
  }

  @Post(`${base}/runs/:runId/steps/:stepId/decision`)
  decideStep(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.decideStep(
        routeOf(request),
        routeParam(request, 'runId'),
        routeParam(request, 'stepId'),
        request.body,
      ),
    )
  }

  @Get(`${base}/:workflowId`)
  getWorkflow(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.getWorkflow(routeOf(request), routeParam(request, 'workflowId')),
    )
  }

  @Post(`${base}/:workflowId/versions`)
  updateWorkflow(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.updateWorkflow(routeOf(request), routeParam(request, 'workflowId'), request.body),
    )
  }

  @Post(`${base}/:workflowId/runs`)
  createRun(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'workflows.request_failed', () =>
      this.workflows.createRun(routeOf(request), routeParam(request, 'workflowId'), request.body),
    )
  }
}
