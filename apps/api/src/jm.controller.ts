import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { JmNarrationService } from './jm-narration.service.js'
import { JmService, type JmLibraryRoute, type JmProjectRoute } from './jm.service.js'
import { JmSegmentReviewService } from './jm-segment-review.service.js'
import { JmTranscriptionService } from './jm-transcription.service.js'

const libraryBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library'
const modelsBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/models'
const taskBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks'

function libraryRouteOf(request: FastifyRequest): JmLibraryRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function projectRouteOf(request: FastifyRequest): JmProjectRoute {
  return { ...libraryRouteOf(request), projectId: routeParam(request, 'projectId') }
}

@Controller()
export class JmController {
  constructor(
    @Inject(JmService) private readonly jm: JmService,
    @Inject(JmNarrationService) private readonly narration: JmNarrationService,
    @Inject(JmTranscriptionService) private readonly transcription: JmTranscriptionService,
    @Inject(JmSegmentReviewService) private readonly segments: JmSegmentReviewService,
  ) {}

  @Get(libraryBase)
  listLibraries(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () => this.jm.listLibraries(libraryRouteOf(request)))
  }

  @Post(libraryBase)
  createLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.createLibrary(libraryRouteOf(request), request.body),
    )
  }

  @Get(`${libraryBase}/trash`)
  listTrash(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () => this.jm.listTrash(libraryRouteOf(request)))
  }

  @Post(`${libraryBase}/default`)
  setDefaultLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.setDefaultLibrary(libraryRouteOf(request), request.body),
    )
  }

  @Get(`${libraryBase}/:libraryId`)
  getLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.getLibrary(libraryRouteOf(request), routeParam(request, 'libraryId')),
    )
  }

  @Post(`${libraryBase}/:libraryId/rename`)
  renameLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.renameLibrary(libraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${libraryBase}/:libraryId/delete`)
  deleteLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.deleteLibrary(libraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${libraryBase}/:libraryId/restore`)
  restoreLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.restoreLibrary(libraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${libraryBase}/:libraryId/uploads`)
  createUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.createUpload(libraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${libraryBase}/:libraryId/uploads/:uploadId/grant`)
  renewUploadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.renewUploadGrant(
        libraryRouteOf(request),
        routeParam(request, 'libraryId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${libraryBase}/:libraryId/uploads/:uploadId/complete`)
  completeUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.completeUpload(
        libraryRouteOf(request),
        routeParam(request, 'libraryId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${libraryBase}/:libraryId/media/:role/read-grants`)
  issueLibraryReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.issueLibraryReadGrant(
        libraryRouteOf(request),
        routeParam(request, 'libraryId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Get(modelsBase)
  listModels(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listModels(libraryRouteOf(request)),
    )
  }

  @Post(taskBase)
  createTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.createTask(projectRouteOf(request), request.body),
    )
  }

  @Get(taskBase)
  listTasks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listTasks(projectRouteOf(request)),
    )
  }

  @Get(`${taskBase}/:taskId`)
  getTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.getTask(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Put(`${taskBase}/:taskId`)
  updateTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.updateTask(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/plan`)
  planTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.planTask(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Put(`${taskBase}/:taskId/segments`)
  saveSegments(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.saveSegments(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/calibrate`)
  calibratePace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.calibratePace(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${taskBase}/:taskId/pace-measurements`)
  listPaceMeasurements(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listPaceMeasurements(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${taskBase}/:taskId/apply-library`)
  applyLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.applyLibrary(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/generate`)
  generateTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.generateTask(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${taskBase}/:taskId/prompts`)
  getPrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.getPrompts(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Put(`${taskBase}/:taskId/prompts`)
  savePrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.savePrompts(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/first-segment/uploads`)
  createFirstSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.createFirstSegmentUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/first-segment/complete`)
  completeFirstSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.completeFirstSegmentUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/tail-frame`)
  extractTailFrame(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.extractTailFrame(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/tail-frame/read-grant`)
  issueTailFrameReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.issueTailFrameReadGrant(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/media/:role/read-grants`)
  issueTaskReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.issueTaskReadGrant(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/benchmark/uploads`)
  createBenchmarkUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.createBenchmarkUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/benchmark/uploads/:uploadId/grant`)
  renewBenchmarkUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.renewBenchmarkUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/benchmark/uploads/:uploadId/complete`)
  completeBenchmarkUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.completeBenchmarkUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Get(`${taskBase}/:taskId/benchmark`)
  getBenchmark(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.getBenchmark(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${taskBase}/:taskId/benchmark/read-grants`)
  issueBenchmarkReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.issueBenchmarkReadGrant(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/transcribe`)
  transcribeTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.transcribe(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${taskBase}/:taskId/transcription`)
  getTranscription(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.getTranscription(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${taskBase}/:taskId/transcription/punctuation-preview`)
  previewPunctuation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.previewPunctuation(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/uploads`)
  createSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.createSegmentUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/uploads/:uploadId/grant`)
  renewSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.renewSegmentUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/uploads/:uploadId/complete`)
  completeSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.completeSegmentUpload(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Get(`${taskBase}/:taskId/segment-reviews`)
  readSegmentReviews(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.readSegmentReviews(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${taskBase}/:taskId/segment-reviews/gate`)
  gateSegmentReviews(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.gateSegmentReviews(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/review`)
  startSegmentReview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.startSegmentReview(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/confirm`)
  confirmSegment(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.confirmSegment(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/restore`)
  restoreSegmentVersion(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.restoreSegmentVersion(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }

  @Post(`${taskBase}/:taskId/segments/:index/read-grants`)
  issueSegmentReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.segments.issueSegmentReadGrant(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'index'),
        request.body,
      ),
    )
  }
}
