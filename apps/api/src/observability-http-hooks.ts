import type { FastifyInstance } from 'fastify'
import { ensureRequestTrace, requestTraceOf } from './observability-context.js'
import { logStructured } from './observability-log.js'

type TraceableRequest = {
  headers?: Record<string, unknown>
  method?: string
  routeOptions?: { url?: string }
  url?: string
}

function routePattern(request: TraceableRequest): string {
  return request.routeOptions?.url ?? '/unmatched'
}

export function installObservabilityHooks(fastify: FastifyInstance): void {
  fastify.addHook('onRequest', async (request, reply) => {
    const raw = request.headers['x-trace-id']
    const { traceId } = ensureRequestTrace(request, raw)
    reply.header('X-Trace-Id', traceId)
  })

  fastify.addHook('onResponse', async (request, reply) => {
    const state = requestTraceOf(request)
    const target = request as unknown as TraceableRequest
    const statusCode = reply.statusCode
    logStructured('info', 'http.request', {
      ...(state === undefined ? {} : { traceId: state.traceId }),
      method: target.method ?? 'UNKNOWN',
      route: routePattern(target),
      statusCode,
      durationMs: state === undefined ? 0 : Math.max(0, Date.now() - state.startedAt),
      outcome: statusCode >= 400 ? 'error' : 'ok',
    })
  })
}
