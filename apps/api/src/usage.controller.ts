import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { UsageService, type UsageRoute } from './usage.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/usage'

function routeOf(request: FastifyRequest): UsageRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

@Controller()
export class UsageController {
  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  @Put(`${base}/budgets`)
  setBudget(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.setBudget(routeOf(request), request.body),
    )
  }

  @Post(`${base}/pricing-rules`)
  createPricingRule(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.createPricingRule(routeOf(request), request.body),
    )
  }

  @Post(`${base}/reversals`)
  reverseReservation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.reverseReservation(routeOf(request), request.body),
    )
  }

  @Get(`${base}/summary`)
  summary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.summary(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/reviews`)
  listReviews(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.listReviews(routeOf(request), queryOf(request)),
    )
  }

  @Get(`${base}/reviews/:reviewId`)
  getReview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.getReview(routeOf(request), routeParam(request, 'reviewId'), queryOf(request)),
    )
  }

  @Post(`${base}/reviews/:reviewId/actions`)
  applyReviewAction(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'usage.request_failed', () =>
      this.usage.applyReviewAction(routeOf(request), routeParam(request, 'reviewId'), request.body),
    )
  }
}
