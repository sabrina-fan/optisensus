import { invocationMoneyView } from './mp-005-views.js'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { AccessError } from './access-policy.js'
import type { ModelInvocationStream } from './mp-005-stream.js'
import { traceIdOfRequest } from './observability-context.js'

function writeSse(reply: FastifyReply, event: string, data: unknown): boolean {
  if (reply.raw.writableEnded || reply.raw.destroyed) return false
  try {
    reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    return true
  } catch {
    return false
  }
}

function streamFailure(error: unknown): { readonly code: string; readonly message: string } {
  if (error instanceof AccessError) return { code: error.code, message: error.message }
  return { code: 'PLATFORM_UNAVAILABLE', message: '中台服务不可用，请稍后重试' }
}

async function pumpEvents(
  stream: ModelInvocationStream,
  reply: FastifyReply,
  isStopped: () => boolean,
): Promise<void> {
  for await (const event of stream.events) {
    if (isStopped()) return
    if (event.type === 'chunk') {
      if (
        !writeSse(reply, 'chunk', {
          status: 'ok',
          invocationId: event.invocationId,
          index: event.index,
          delta: event.delta,
        })
      ) {
        return
      }
      continue
    }
    if (event.type === 'completed') {
      writeSse(reply, 'completed', {
        status: 'ok',
        replayed: event.replayed,
        invocation: invocationMoneyView(event.invocation, reply.request.headers['x-optisensus-money']),
      })
      return
    }
    writeSse(reply, 'error', { status: 'error', code: event.code, message: event.message })
    return
  }
}

export async function serveModelInvocationStream(
  stream: ModelInvocationStream,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  let stopped = false
  const stop = (): void => {
    stopped = true
    stream.abort()
  }
  request.raw.on('close', stop)
  reply.raw.on('close', stop)
  reply.hijack()
  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Trace-Id': traceIdOfRequest(request),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  try {
    await pumpEvents(stream, reply, () => stopped)
  } catch (error) {
    if (!stopped) {
      writeSse(reply, 'error', { status: 'error', ...streamFailure(error) })
    }
  } finally {
    request.raw.off('close', stop)
    reply.raw.off('close', stop)
    if (!reply.raw.writableEnded) reply.raw.end()
  }
}
