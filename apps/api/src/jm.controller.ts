import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { JmService, type JmLibraryRoute, type JmProjectRoute } from './jm.service.js'

const libraryBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library'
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
  constructor(@Inject(JmService) private readonly jm: JmService) {}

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

  @Post(taskBase)
  createTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.createTask(projectRouteOf(request), request.body),
    )
  }

  @Get(`${taskBase}/:taskId`)
  getTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.getTask(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${taskBase}/:taskId/apply-library`)
  applyLibrary(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.applyLibrary(projectRouteOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${taskBase}/:taskId/media/:role/read-grants`)
  issueTaskReadGrant(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'jm.request_failed', () =>
      this.jm.issueTaskReadGrant(
        projectRouteOf(request),
        routeParam(request, 'taskId'),
        routeParam(request, 'role'),
        request.body,
      ),
    )
  }
}
