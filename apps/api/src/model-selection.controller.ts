import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { modelRouteOf } from './model-http.js'
import { ModelSelectionService } from './model-selection.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models/selections'

@Controller()
export class ModelSelectionController {
  constructor(@Inject(ModelSelectionService) private readonly selections: ModelSelectionService) {}

  @Get(base)
  listSelections(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.selection_failed', () =>
      this.selections.listSelections(modelRouteOf(request)),
    )
  }

  @Put(`${base}/:purpose`)
  upsertSelection(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.selection_failed', () =>
      this.selections.upsertSelection(modelRouteOf(request), routeParam(request, 'purpose'), request.body),
    )
  }

  @Post(`${base}/:purpose/reset`)
  resetSelection(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.selection_failed', () =>
      this.selections.resetSelection(modelRouteOf(request), routeParam(request, 'purpose'), request.body),
    )
  }
}
