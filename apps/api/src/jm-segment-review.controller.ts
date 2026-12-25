import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmSegmentReviewService } from './jm-segment-review.service.js'
import { jmProjectRouteOf, jmTaskBase } from './jm-route.js'

@Controller()
export class JmSegmentReviewController {
  constructor(@Inject(JmSegmentReviewService) private readonly segments: JmSegmentReviewService) {}

  @Post(`${jmTaskBase}/:taskId/segments/:index/uploads`)
  createSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.createSegmentUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segments/:index/uploads/:uploadId/grant`)
  renewSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.renewSegmentUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segments/:index/uploads/:uploadId/complete`)
  completeSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.completeSegmentUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Get(`${jmTaskBase}/:taskId/segment-reviews`)
  readSegmentReviews(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.readSegmentReviews(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segment-reviews/gate`)
  gateSegmentReviews(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.gateSegmentReviews(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segments/:index/review`)
  startSegmentReview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.startSegmentReview(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segments/:index/confirm`)
  confirmSegment(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.confirmSegment(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segments/:index/restore`)
  restoreSegmentVersion(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.restoreSegmentVersion(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/segments/:index/read-grants`)
  issueSegmentReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.issueSegmentReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }
}
