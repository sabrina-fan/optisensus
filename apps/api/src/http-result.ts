import type { FastifyReply, FastifyRequest } from 'fastify'
import { AuthError } from '@optisensus/database'
import { AccessError } from './access-policy.js'
import { IdentityConfigError } from './identity-config.js'

export type HttpResult = {
  status: number
  body: unknown
  contentType?: string
  headers?: Record<string, string | string[]>
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined
}

export function requestHeader(request: FastifyRequest, name: string): string | undefined {
  return headerValue(request.headers[name])
}

export function routeParam(request: FastifyRequest, name: string): string {
  const params = request.params
  if (typeof params !== 'object' || params === null) return ''
  const value = (params as Record<string, unknown>)[name]
  return typeof value === 'string' ? value : ''
}

function send(reply: FastifyReply, result: HttpResult): void {
  reply.header('Cache-Control', 'no-store')
  if (result.headers) {
    for (const [name, value] of Object.entries(result.headers)) reply.header(name, value)
  }
  reply
    .code(result.status)
    .type(result.contentType ?? 'application/json; charset=utf-8')
    .send(result.body)
}

export function sendHttpFailure(reply: FastifyReply, event: string, error: unknown): void {
  if (reply.sent || reply.raw.headersSent) return
  if (error instanceof AuthError || error instanceof IdentityConfigError || error instanceof AccessError) {
    send(reply, { status: error.status, body: { code: error.code, message: error.message } })
    return
  }
  console.error(
    JSON.stringify({
      event,
      errorName: error instanceof Error ? error.name : 'Unknown',
    }),
  )
  send(reply, { status: 500, body: { code: 'INTERNAL_ERROR', message: '服务暂时无法处理请求' } })
}

export async function executeHttpResult(
  reply: FastifyReply,
  failureEvent: string,
  action: () => Promise<HttpResult>,
): Promise<void> {
  try {
    send(reply, await action())
  } catch (error) {
    sendHttpFailure(reply, failureEvent, error)
  }
}
