import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { JmNarrationService } from './jm-narration.service.js'
import { JmPromptService } from './jm-prompt.service.js'
import {
  jmLibraryBase,
  jmLibraryRouteOf,
  jmModelsBase,
  jmProjectRouteOf,
  jmTaskBase,
  jmTourRouteOf,
} from './jm-route.js'
import { JmService } from './jm.service.js'
import { JmTourService } from './jm-tour.service.js'
import { JmTranscriptionService } from './jm-transcription.service.js'

const jmProjectBase = jmTaskBase.slice(0, -'/tasks'.length)

@Controller()
export class JmController {
  constructor(
    @Inject(JmService) private readonly jm: JmService,
    @Inject(JmNarrationService) private readonly narration: JmNarrationService,
    @Inject(JmPromptService) private readonly prompts: JmPromptService,
    @Inject(JmTranscriptionService) private readonly transcription: JmTranscriptionService,
    @Inject(JmTourService) private readonly tour: JmTourService,
  ) {}

  @Get(jmLibraryBase)
  listLibraries(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.listLibraries(jmLibraryRouteOf(request)),
    )
  }

  @Post(jmLibraryBase)
  createLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.createLibrary(jmLibraryRouteOf(request), request.body),
    )
  }

  @Get(`${jmLibraryBase}/trash`)
  listTrash(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () => this.jm.listTrash(jmLibraryRouteOf(request)))
  }

  @Post(`${jmLibraryBase}/default`)
  setDefaultLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.setDefaultLibrary(jmLibraryRouteOf(request), request.body),
    )
  }

  @Get(`${jmLibraryBase}/:libraryId`)
  getLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.getLibrary(jmLibraryRouteOf(request), routeParam(request, 'libraryId')),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/rename`)
  renameLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.renameLibrary(jmLibraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/delete`)
  deleteLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.deleteLibrary(jmLibraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/restore`)
  restoreLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.restoreLibrary(jmLibraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/uploads`)
  createUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.createUpload(jmLibraryRouteOf(request), routeParam(request, 'libraryId'), request.body),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/uploads/:uploadId/grant`)
  renewUploadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.renewUploadGrant(
        jmLibraryRouteOf(request),
        routeParam(request, 'libraryId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/uploads/:uploadId/complete`)
  completeUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.completeUpload(
        jmLibraryRouteOf(request),
        routeParam(request, 'libraryId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${jmLibraryBase}/:libraryId/media/:role/read-grants`)
  issueLibraryReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.issueLibraryReadGrant(
        jmLibraryRouteOf(request),
        routeParam(request, 'libraryId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Get(jmModelsBase)
  listModels(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listModels(jmLibraryRouteOf(request)),
    )
  }

  @Post(jmTaskBase)
  createTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.createTask(jmProjectRouteOf(request), request.body),
    )
  }

  @Get(jmTaskBase)
  listTasks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listTasks(jmProjectRouteOf(request)),
    )
  }

  @Get(`${jmTaskBase}/trash`)
  listTaskTrash(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listTaskTrash(jmProjectRouteOf(request)),
    )
  }

  @Get(`${jmTaskBase}/:taskId`)
  getTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.getTask(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Put(`${jmTaskBase}/:taskId`)
  updateTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.updateTask(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/delete`)
  deleteTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.deleteTask(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/restore`)
  restoreTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.restoreTask(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/purge`)
  purgeTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.purgeTask(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/plan`)
  planTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.planTask(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Put(`${jmTaskBase}/:taskId/segments`)
  saveSegments(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.saveSegments(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/calibrate`)
  calibratePace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.calibratePace(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/pace-measurements`)
  measurePace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.calibratePace(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
        'measure',
      ),
    )
  }

  @Get(`${jmTaskBase}/:taskId/pace-measurements`)
  listPaceMeasurements(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.listPaceMeasurements(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/apply-library`)
  applyLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.applyLibrary(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/generate`)
  generateTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.generateTask(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${jmTaskBase}/:taskId/prompts`)
  getPrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.prompts.getPrompts(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Put(`${jmTaskBase}/:taskId/prompts`)
  savePrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.prompts.savePrompts(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/first-segment/uploads`)
  createFirstSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.prompts.createFirstSegmentUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/first-segment/complete`)
  completeFirstSegmentUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.prompts.completeFirstSegmentUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/tail-frame`)
  extractTailFrame(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.prompts.extractTailFrame(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/tail-frame/read-grant`)
  issueTailFrameReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.prompts.issueTailFrameReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/media/:role/read-grants`)
  issueTaskReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.narration.issueTaskReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/benchmark/uploads`)
  createBenchmarkUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.createBenchmarkUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/benchmark/uploads/:uploadId/grant`)
  renewBenchmarkUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.renewBenchmarkUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/benchmark/uploads/:uploadId/complete`)
  completeBenchmarkUpload(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.completeBenchmarkUpload(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'uploadId'),
        request.body,
      ),
    )
  }

  @Get(`${jmTaskBase}/:taskId/benchmark`)
  getBenchmark(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.getBenchmark(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/benchmark/read-grants`)
  issueBenchmarkReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.issueBenchmarkReadGrant(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Post(`${jmTaskBase}/:taskId/transcribe`)
  transcribeTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.transcribe(jmProjectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${jmTaskBase}/:taskId/transcription`)
  getTranscription(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.getTranscription(jmProjectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${jmTaskBase}/:taskId/transcription/punctuation-preview`)
  previewPunctuation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.transcription.previewPunctuation(
        jmProjectRouteOf(request),
        routeParam(request, 'taskId'),
        request.body,
      ),
    )
  }

  @Get(`${jmProjectBase}/tour/catalog`)
  tourCatalog(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () => this.tour.catalog(jmProjectRouteOf(request)))
  }

  @Get(`${jmTaskBase}/:taskId/tour`)
  readTour(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.tour.readTour(jmTourRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Put(`${jmTaskBase}/:taskId/tour`)
  saveTourPlan(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.tour.savePlan(jmTourRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${jmTaskBase}/:taskId/tour/optimize`)
  optimizeTourPending(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.tour.optimizePending(jmTourRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Get(`${jmTaskBase}/:taskId/tour/history`)
  readTourHistory(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.tour.readHistory(jmTourRouteOf(request), routeParam(request, 'taskId')),
    )
  }
}
