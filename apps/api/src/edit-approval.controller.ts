import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { EditApprovalHttpService } from './edit-approval-http.service.js'
import type { EditApprovalRoute } from './edit-approval-http-support.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/edits'

function routeOf(request: FastifyRequest): EditApprovalRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

@Controller()
export class EditApprovalController {
  constructor(@Inject(EditApprovalHttpService) private readonly edits: EditApprovalHttpService) {}

  @Get(`${base}/options`)
  options(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.options(routeOf(request)),
    )
  }

  @Get(base)
  list(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () => this.edits.list(routeOf(request)))
  }

  @Post(base)
  create(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.create(routeOf(request), request.body),
    )
  }

  @Get(`${base}/:editId`)
  detail(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.detail(routeOf(request), routeParam(request, 'editId')),
    )
  }

  @Post(`${base}/:editId/remove`)
  remove(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.remove(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/:editId/approvals`)
  approvals(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.approvals(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/:editId/rechoose`)
  rechoose(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.rechoose(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/:editId/revise`)
  revise(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.revise(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/:editId/revoke`)
  revoke(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.revoke(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/:editId/pause`)
  pause(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.pause(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }

  @Post(`${base}/:editId/resume`)
  resume(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'edit_approval.request_failed', () =>
      this.edits.resume(routeOf(request), routeParam(request, 'editId'), request.body),
    )
  }
}
