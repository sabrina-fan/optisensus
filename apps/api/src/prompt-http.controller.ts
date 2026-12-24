import { Controller, Delete, Get, Inject, Patch, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { PromptService, type PromptRoute } from './prompt-http.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/prompts'

function routeOf(request: FastifyRequest): PromptRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  if (typeof query !== 'object' || query === null || Array.isArray(query)) return {}
  return { ...(query as Record<string, unknown>) }
}

@Controller()
export class PromptController {
  constructor(@Inject(PromptService) private readonly prompts: PromptService) {}

  @Get(base)
  listPrompts(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.listPrompts(routeOf(request), queryOf(request)),
    )
  }

  @Post(base)
  createPrompt(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.createPrompt(routeOf(request), request.body),
    )
  }

  @Get(`${base}/categories`)
  listCategories(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.listCategories(routeOf(request)),
    )
  }

  @Post(`${base}/categories`)
  createCategory(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.createCategory(routeOf(request), request.body),
    )
  }

  @Patch(`${base}/categories/:categoryCode`)
  updateCategory(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.updateCategory(routeOf(request), routeParam(request, 'categoryCode'), request.body),
    )
  }

  @Post(`${base}/categories/:categoryCode/update`)
  updateCategoryAlias(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.updateCategory(routeOf(request), routeParam(request, 'categoryCode'), request.body),
    )
  }

  @Post(`${base}/categories/:categoryCode/sync`)
  syncCategory(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.syncCategory(routeOf(request), routeParam(request, 'categoryCode'), request.body),
    )
  }

  @Get(`${base}/references`)
  listReferences(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.listReferences(routeOf(request)),
    )
  }

  @Get(`${base}/references/:referenceId`)
  readReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.readReference(routeOf(request), routeParam(request, 'referenceId')),
    )
  }

  @Get(`${base}/:promptId`)
  getPrompt(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.getPrompt(routeOf(request), routeParam(request, 'promptId')),
    )
  }

  @Patch(`${base}/:promptId`)
  updatePrompt(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.updatePrompt(routeOf(request), routeParam(request, 'promptId'), request.body),
    )
  }

  @Delete(`${base}/:promptId`)
  deletePrompt(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.deletePrompt(routeOf(request), routeParam(request, 'promptId'), request.body),
    )
  }

  @Post(`${base}/:promptId/update`)
  updatePromptAlias(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.updatePrompt(routeOf(request), routeParam(request, 'promptId'), request.body),
    )
  }

  @Post(`${base}/:promptId/delete`)
  deletePromptAlias(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.deletePrompt(routeOf(request), routeParam(request, 'promptId'), request.body),
    )
  }

  @Post(`${base}/:promptId/references`)
  createReference(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'prompts.request_failed', () =>
      this.prompts.createReference(routeOf(request), routeParam(request, 'promptId'), request.body),
    )
  }
}
