import type { FastifyRequest } from 'fastify'
import { requestHeader, routeParam } from './http-result.js'
import type { ModelRoute } from './model-route.js'

export function modelRouteOf(request: FastifyRequest): ModelRoute {
  return {
    workspaceId: routeParam(request, 'workspaceId'),
    workbench: routeParam(request, 'workbench'),
    cookieHeader: requestHeader(request, 'cookie'),
  }
}

export function queryOf(request: FastifyRequest): Record<string, unknown> {
  const query = request.query
  return typeof query === 'object' && query !== null && !Array.isArray(query)
    ? (query as Record<string, unknown>)
    : {}
}
