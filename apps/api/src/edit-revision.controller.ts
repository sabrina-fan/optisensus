import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { EditApprovalRoute } from './edit-approval-http-support.js'
import { EditRevisionHttpService } from './edit-revision-http.service.js'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits/:editId'

function routeOf(request: FastifyRequest): EditApprovalRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class EditRevisionController {
  constructor(@Inject(EditRevisionHttpService) private readonly revisions: EditRevisionHttpService) {}

  @Get(`${base}/revisions`)
  workspace(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.getWorkspace(routeOf(request), routeParam(request, 'editId')),
    )
  }

  @Post(`${base}/layout-preview`)
  layoutPreview(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.layoutPreview(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/annotations`)
  createAnnotation(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.createAnnotation(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/annotations/:annotationId/attachments/:attachmentId/remove`)
  removeAttachment(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.removeAttachment(
        routeOf(request),
        routeParam(request, 'editId'),
        routeParam(request, 'annotationId'),
        routeParam(request, 'attachmentId'),
      ),
    )
  }

  @Post(`${base}/patches/generate`)
  generatePatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.generatePatch(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/patches/:patchId/reject`)
  rejectPatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.rejectPatch(
        routeOf(request),
        routeParam(request, 'editId'),
        routeParam(request, 'patchId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/patches/:patchId/apply`)
  applyPatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.applyPatch(
        routeOf(request),
        routeParam(request, 'editId'),
        routeParam(request, 'patchId'),
        request.body,
      ),
    )
  }

  @Post(`${base}/revisions/undo`)
  undoRevision(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_revision.request_failed', () =>
      this.revisions.undoRevision(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }
}
