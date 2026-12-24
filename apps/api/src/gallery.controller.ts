import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { GalleryTemplateService } from './gallery-template.service.js'
import { GalleryService } from './gallery.service.js'
import type { GalleryProjectRequestRoute, GalleryRequestRoute } from './gallery-scope.js'

const workspaceBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/gallery'
const projectBase = `${workspaceBase}/projects/:projectId`

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

function routeOf(request: FastifyRequest): GalleryRequestRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function projectRouteOf(request: FastifyRequest): GalleryProjectRequestRoute {
  return { ...routeOf(request), projectId: routeParam(request, 'projectId') }
}

@Controller()
export class GalleryController {
  constructor(
    @Inject(GalleryService) private readonly gallery: GalleryService,
    @Inject(GalleryTemplateService) private readonly templates: GalleryTemplateService,
  ) {}

  @Get(`${workspaceBase}/entries`)
  listEntries(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.listEntries(routeOf(request), queryOf(request)),
    )
  }

  @Post(`${workspaceBase}/entries`)
  createEntry(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.createEntry(routeOf(request), request.body),
    )
  }

  @Get(`${workspaceBase}/entries/:entryId`)
  readEntry(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.readEntry(routeOf(request), routeParam(request, 'entryId')),
    )
  }

  @Get(`${workspaceBase}/entries/:entryId/media/:field`)
  entryMedia(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.entryMedia(routeOf(request), routeParam(request, 'entryId'), routeParam(request, 'field')),
    )
  }

  @Get(`${workspaceBase}/templates`)
  listTemplates(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.templates.listTemplates(routeOf(request), queryOf(request)),
    )
  }

  @Post(`${workspaceBase}/templates`)
  createTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.templates.createTemplate(routeOf(request), request.body),
    )
  }

  @Get(`${workspaceBase}/templates/:templateId`)
  readTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.templates.readTemplate(routeOf(request), routeParam(request, 'templateId'), queryOf(request)),
    )
  }

  @Post(`${workspaceBase}/templates/:templateId/update`)
  updateTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.templates.updateTemplate(routeOf(request), routeParam(request, 'templateId'), request.body),
    )
  }

  @Post(`${workspaceBase}/templates/:templateId/retire`)
  retireTemplate(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.templates.retireTemplate(routeOf(request), routeParam(request, 'templateId'), request.body),
    )
  }

  @Get(`${projectBase}/history-clips`)
  listClips(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.listClips(projectRouteOf(request), queryOf(request)),
    )
  }

  @Post(`${projectBase}/history-clips`)
  createClip(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.createClip(projectRouteOf(request), request.body),
    )
  }

  @Post(`${projectBase}/history-clips/:clipId/delete`)
  deleteClip(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.setClipStatus(projectRouteOf(request), routeParam(request, 'clipId'), 'deleted'),
    )
  }

  @Post(`${projectBase}/history-clips/:clipId/restore`)
  restoreClip(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.setClipStatus(projectRouteOf(request), routeParam(request, 'clipId'), 'ready'),
    )
  }

  @Get(`${projectBase}/tasks`)
  listTasks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.listTasks(projectRouteOf(request), queryOf(request)),
    )
  }

  @Post(`${projectBase}/tasks`)
  createTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.createTask(projectRouteOf(request), request.body),
    )
  }

  @Get(`${projectBase}/tasks/:taskId`)
  readTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'gallery.request_failed', () =>
      this.gallery.readTask(projectRouteOf(request), routeParam(request, 'taskId')),
    )
  }
}
