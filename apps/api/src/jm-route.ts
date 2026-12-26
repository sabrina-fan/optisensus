import type { FastifyRequest } from 'fastify'
import { requestHeader, routeParam } from './http-result.js'
import type { JmLibraryRoute, JmProjectRoute } from './jm-access.js'

export const jmLibraryBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/library'
export const jmModelsBase = 'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/jm/models'
export const jmTaskBase =
  'v1/workbench/workspaces/:workspaceId/workbenches/:workbench/projects/:projectId/jm/tasks'

export function jmLibraryRouteOf(request: FastifyRequest): JmLibraryRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

export function jmProjectRouteOf(request: FastifyRequest): JmProjectRoute {
  return { ...jmLibraryRouteOf(request), projectId: routeParam(request, 'projectId') }
}

export type JmTourRoute = JmProjectRoute & { summaryHistory: boolean }

export function jmTourRouteOf(request: FastifyRequest): JmTourRoute {
  const { history } = request.query as { history?: unknown }
  return { ...jmProjectRouteOf(request), summaryHistory: history === 'summary' }
}
