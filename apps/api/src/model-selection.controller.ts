import { Controller, Get, Inject, Post, Put, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, routeParam } from './http-result.js'
import { modelRouteOf } from './model-http.js'
import { ModelSelectionService } from './model-selection.service.js'

const models = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/models'
const base = `${models}/selections`

@Controller()
export class ModelSelectionController {
  constructor(@Inject(ModelSelectionService) private readonly selections: ModelSelectionService) {}

  @Get(`${models}/system-prompts`)
  readSystemPrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.system_prompts_failed', () =>
      this.selections.readSystemPrompts(
        modelRouteOf(request),
        new URL(request.url, 'http://localhost').searchParams.get('editSkills') === '1',
      ),
    )
  }

  @Put(`${models}/system-prompts`)
  saveSystemPrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'models.system_prompts_failed', () =>
      this.selections.saveSystemPrompts(modelRouteOf(request), request.body),
    )
  }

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
