import type { FastifyReply, FastifyRequest } from 'fastify'
import type { ServerResponse } from 'node:http'
import type { DepthVideoStream } from './depth-video-source.js'
import { traceIdOfRequest } from './observability-context.js'

function waitDrain(response: ServerResponse, signal: AbortSignal): Promise<void> {
  if (signal.aborted || response.destroyed || response.writableEnded) return Promise.resolve()
  return new Promise((resolve) => {
    const done = (): void => {
      response.off('drain', done)
      response.off('close', done)
      response.off('error', done)
      signal.removeEventListener('abort', done)
      resolve()
    }
    response.once('drain', done)
    response.once('close', done)
    response.once('error', done)
    signal.addEventListener('abort', done, { once: true })
  })
}

async function pumpStream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  raw: ServerResponse,
  signal: AbortSignal,
): Promise<boolean> {
  for (;;) {
    if (signal.aborted) return false
    const { done, value } = await reader.read()
    if (done) return true
    if (signal.aborted) return false
    if (!raw.write(value)) await waitDrain(raw, signal)
  }
}

function openRaw(raw: ServerResponse): boolean {
  return !raw.writableEnded && !raw.destroyed
}

async function cleanupStream(
  stream: DepthVideoStream,
  reader: ReadableStreamDefaultReader<Uint8Array>,
  raw: ServerResponse,
  completed: boolean,
  signal: AbortSignal,
): Promise<void> {
  if (!completed || signal.aborted) {
    await reader.cancel().catch(() => undefined)
    if (signal.aborted && openRaw(raw)) raw.destroy()
  }
  await stream.release().catch(() => undefined)
  if (openRaw(raw)) raw.end()
}

export async function serveDepthVideoStream(
  stream: DepthVideoStream,
  request: FastifyRequest,
  reply: FastifyReply,
  signal: AbortSignal,
): Promise<void> {
  reply.hijack()
  reply.raw.writeHead(stream.status, {
    'Cache-Control': 'no-store',
    'X-Trace-Id': traceIdOfRequest(request),
    ...stream.headers,
    'Content-Type': stream.contentType,
  })
  const reader = stream.body.getReader()
  let completed = false
  try {
    completed = await pumpStream(reader, reply.raw, signal)
    if (completed && !signal.aborted) reply.raw.end()
  } catch {
    if (openRaw(reply.raw)) reply.raw.destroy()
  } finally {
    await cleanupStream(stream, reader, reply.raw, completed, signal)
  }
}
