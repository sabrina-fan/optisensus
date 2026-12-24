import type { IncomingMessage, ServerResponse } from 'node:http'
import { SimHttpError, type SimRequestRecord } from './mp-005-simulator-types.mts'

const TRACE = /^[A-Za-z0-9._:-]{1,64}$/u

export function header(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name]
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined
}

export function traceOf(record: SimRequestRecord): string {
  return record.traceHeader !== undefined && TRACE.test(record.traceHeader)
    ? record.traceHeader
    : 'trace-unavailable'
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  const bytes = Buffer.from(JSON.stringify(body), 'utf8')
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(bytes.length),
  })
  response.end(bytes)
}

export function writeSseHeaders(response: ServerResponse, traceId: string): void {
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Trace-Id': traceId,
  })
}

export function writeSse(
  response: ServerResponse,
  event: 'chunk' | 'completed' | 'error',
  data: Record<string, unknown>,
): boolean {
  if (response.writableEnded || response.destroyed) return false
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  return true
}

export function sendProblem(
  response: ServerResponse,
  status: number,
  code: string,
  traceId: string,
  retryable = false,
): void {
  sendJson(response, status, { code, message: code, retryable, traceId })
}

export async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += buffer.length
    if (size > 1024 * 1024) throw new SimHttpError(413, 'INVALID_REQUEST')
    chunks.push(buffer)
  }
  if (size === 0) throw new SimHttpError(400, 'INVALID_REQUEST')
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new SimHttpError(400, 'INVALID_REQUEST')
  }
}

function decodeParts(pathname: string): string[] | undefined {
  try {
    return pathname
      .split('/')
      .filter((part) => part.length > 0)
      .map((part) => decodeURIComponent(part))
  } catch {
    return undefined
  }
}

export function requireParts(pathname: string): string[] {
  const parts = decodeParts(pathname)
  if (!parts) throw new SimHttpError(400, 'INVALID_REQUEST')
  if (parts[0] !== 'v1' || parts[1] !== 'models') throw new SimHttpError(404, 'NOT_FOUND')
  return parts
}
