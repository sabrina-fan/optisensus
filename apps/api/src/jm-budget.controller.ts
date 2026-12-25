import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmBudgetService } from './jm-budget.service.js'
import { jmProjectRouteOf, jmTaskBase } from './jm-route.js'

@Controller()
export class JmBudgetController {
  constructor(@Inject(JmBudgetService) private readonly budget: JmBudgetService) {}

  @Get(`${jmTaskBase}/:taskId/budget`)
  getTaskBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.getTaskBudget(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Put(`${jmTaskBase}/:taskId/budget`)
  updateTaskBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.updateTaskBudget(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/budget/reserve`)
  reserveBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.reserveBudget(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/budget/requests/:requestId/release`)
  releaseBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.releaseBudget(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'requestId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/budget/requests/:requestId/mark-review`)
  markBudgetReview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.markBudgetReview(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'requestId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/budget/requests/:requestId/settle`)
  settleBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.settleBudget(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'requestId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/budget/requests/:requestId/reverse`)
  reverseBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.budget.reverseBudget(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'requestId'),
        request.body,
      ),
    )
  }
}
