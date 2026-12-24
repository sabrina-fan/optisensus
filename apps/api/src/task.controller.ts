import { Controller, Get, Inject, Post, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { executeHttpResult, requestHeader, routeParam } from './http-result.js'
import { TaskService, type TaskRoute } from './task.service.js'

const base = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/tasks'

function routeOf(request: FastifyRequest): TaskRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    projectId: routeParam(request, 'projectId'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}

@Controller()
export class TaskController {
  constructor(@Inject(TaskService) private readonly tasks: TaskService) {}

  @Post(base)
  createTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.createTask(routeOf(request), request.body),
    )
  }

  @Get(base)
  listTasks(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () => this.tasks.listTasks(routeOf(request)))
  }

  @Get(`${base}/:taskId`)
  getTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.getTask(routeOf(request), routeParam(request, 'taskId')),
    )
  }

  @Get(`${base}/:taskId/events`)
  listEvents(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.listEvents(
        routeOf(request),
        routeParam(request, 'taskId'),
        queryOf(request),
        requestHeader(request, 'last-event-id'),
      ),
    )
  }

  @Post(`${base}/:taskId/approve`)
  approveTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.approveTask(routeOf(request), routeParam(request, 'taskId'), request.body),
    )
  }

  @Post(`${base}/:taskId/cancel`)
  cancelTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.cancelTask(routeOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${base}/:taskId/reconcile`)
  reconcileTask(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.reconcileTask(routeOf(request), routeParam(request, 'taskId')),
    )
  }

  @Post(`${base}/:taskId/authorization`)
  updateAuthorization(@Req() request: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    return executeHttpResult(reply, 'tasks.request_failed', () =>
      this.tasks.updateAuthorization(routeOf(request), routeParam(request, 'taskId'), request.body),
    )
  }
}
